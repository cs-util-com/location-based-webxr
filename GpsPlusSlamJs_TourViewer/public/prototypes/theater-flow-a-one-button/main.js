// The page of variant A: one large button at the thumb whose meaning follows
// the state. Every change goes through `step`, which takes it from the table
// in scene.js and reports it to the flow log.
import { createCast } from "../theater-flow-shared/cast.js";
import { EYES, mountRoom } from "../theater-flow-shared/fake-room.js";
import {
  CHARACTERS,
  createPlayer,
  createTake,
  exportScene,
  saveTake,
  startingScene,
  takeFrame,
} from "../theater-flow-shared/fake-takes.js";
import { createFlowLog } from "../theater-flow-shared/flow-log.js";
import { onHold, SETTLE_MS } from "../theater-flow-shared/thumb.js";
import { createScene, nextState } from "./scene.js";

const $ = (selector) => document.querySelector(selector);
const ICONS = {
  record: '<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/>',
  place: '<ellipse cx="12" cy="17" rx="9" ry="4"/><path d="M12 3v13M8 12l4 4 4-4"/>',
  yes: '<path d="M4 13l5 5L20 6"/>',
  no: '<path d="M5 5l14 14M19 5L5 19"/>',
  next: '<circle cx="10" cy="8" r="4"/><path d="M3 20c0-8 14-8 14 0M19 5v6M16 8h6"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" fill="currentColor"/>',
  bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  wait: '<path class="turn" d="M12 3a9 9 0 1 1-9 9"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const start = startingScene();
const flow = createFlowLog({ variant: "a", start: start.interrupted ? "recovering" : "placing" });
const room = mountRoom();
const cast = createCast(room.scene);
const player = createPlayer();
const scene = createScene(Object.entries(CHARACTERS).map(([id, { name }]) => ({ id, name, figure: id })));
const roleOf = (take) => scene.roles.find((r) => r.id === take.character);
for (const take of start.takes) scene.keep(roleOf(take), take);

const settings = {};
let role = null; // who is played
let draft = null; // the take not kept yet: { role, take, reason? }
let dropped = []; // drafts that undo brings back, each with the state it was in
let place = null; // where the take being recorded began
let countS = 0;
let problem = ""; // why the last save or export failed
let file = ""; // the exported file's name
let hold = null; // the timer of the finger on the stop area
let adding = false;
let changedAt = 0;

const seconds = (s) => `${Math.max(1, Math.round(s))} s`;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const colourOf = (r) => CHARACTERS[r.figure].colour;
const small = (r) => CHARACTERS[r.figure].sizeM < 1;
const label = (entry) => `${entry.role.name}, take ${entry.n}`;
function playingAlong() {
  const names = scene.playing(role).map((e) => e.role.name);
  if (names.length === 0) return "Nobody else plays yet.";
  if (names.length === 1) return `${names[0]} plays along.`;
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)} play along.`;
}

function step(event, detail = "", wanted) {
  const to = nextState(flow.state, event, wanted);
  endHold();
  if (event !== "failed") problem = "";
  flow.go(to, event, detail);
  changedAt = performance.now();
  enter(to);
  render();
}

/** What the phone and the clock do in a state. */
function enter(state) {
  if (["reviewing", "saving", "recovering", "recording"].includes(state)) return;
  const acts = ["ready", "retake", "countdown"].includes(state);
  room.setEye(acts && small(role) ? EYES.low : EYES.stand);
  if (state === "playing") return;
  // At rest the others stand where their takes begin.
  player.pause();
  player.setTakes(scene.playing(acts ? role : null).map((e) => e.take));
  player.seek(0);
}

// ---- the flow ----
function placeStage() {
  const point = room.groundAhead();
  if (!point) return;
  room.setReticle(null);
  room.setStage(point);
  room.useTilt().then(
    () => ($("#tilt").textContent = "The phone's tilt turns the view."),
    (e) => ($("#tilt").textContent = `Drag to look around. ${e.message}`),
  );
  step("place");
}
function choose(next, event = "choose") {
  role = next;
  adding = false;
  step(event, role.name);
}
function record() {
  countS = settings.countdownS;
  cast.prepare([...scene.playing(role).map((e) => e.take.character), role.figure]);
  step("record", role.name);
}
function startTake() {
  $("#rec time").textContent = clock(0);
  place = room.phone();
  player.setTakes(scene.playing(role).map((e) => e.take));
  player.play(0, Infinity);
  step("countdown end", role.name);
}
function endTake(event, lengthS = player.time) {
  const take = createTake({ character: role.figure, lengthS: Math.max(0.3, lengthS), place });
  draft = { role, take, reason: "The phone showed something else, so the recording stopped." };
  showDraft(event === "interrupt");
  step(event, `${role.name}, ${seconds(take.lengthS)}`);
}
/** Plays the draft with the others, seen from its front; still at its end
 *  while the person decides about a take that was cut off. */
function showDraft(still) {
  role = draft.role;
  player.setTakes([...scene.playing(role).map((e) => e.take), draft.take]);
  room.watch(takeFrame(draft.take));
  if (still) {
    player.pause();
    player.seek(draft.take.lengthS);
  } else {
    player.play(0, draft.take.lengthS);
  }
}
async function keep() {
  step("keep", role.name);
  try {
    await saveTake(draft.take);
  } catch (e) {
    problem = e.message;
    return step("failed", problem);
  }
  const entry = scene.keep(role, draft.take);
  draft = null;
  dropped = [];
  step("done", label(entry));
}
function lookAtCutOff() {
  showDraft(false);
  step("recover", role.name);
}
function drop(event) {
  // The next try begins where this one did, not where it was looked at.
  room.standAt(draft.take.place);
  dropped.push({ ...draft, from: flow.state });
  draft = null;
  step(event, role.name);
}
/** Shows the take dropped last. One that waits for its decision takes its
 *  place at the far end of the row, so undoing again comes back to it. */
function bringBack() {
  const { from, ...back } = dropped.pop();
  if (draft) dropped.unshift({ ...draft, from: flow.state });
  draft = back;
  showDraft(from === "recovering");
  step("undo", role.name, from);
}
function playScene() {
  player.setTakes(scene.playing().map((e) => e.take));
  player.play(0);
  step("play");
}
async function exportPlay() {
  step("export");
  try {
    file = (await exportScene(scene.playing().map((e) => e.take))).name;
  } catch (e) {
    problem = e.message;
    return step("failed", problem);
  }
  step("done", file);
}
/** A change of the takes: `use`, `delete` or `undo`. */
function change(event, entry, run) {
  run();
  step(event, label(entry));
}
function setAdding(on) {
  adding = on;
  render();
}

// ---- what each state shows: a sentence, the button, at most one thing on
// each side of it, or a sheet ----
function toTakes() {
  const n = scene.entries.length;
  return n || scene.deleted ? { text: "Takes", badge: n, run: () => step("takes") } : null;
}
const another = () => (dropped.length ? " Another take was dropped." : "");
const readyHud = () => ({
  title: `You play: ${role.name}`,
  text: `${dropped.length ? "The last take was dropped. " : ""}${small(role) ? "Hold the phone low, where its head is. " : ""}${playingAlong()}`,
  undo: dropped.length && bringBack,
  main: ["record", "Record", record],
  left: { text: role.name, dot: colourOf(role), name: `Change the character, now ${role.name}`, run: () => step("characters") },
  right: toTakes(),
});
const HUD = {
  placing: () => ({ title: "Where is the stage?", text: "Point the phone at the floor.", main: ["place", "Place the stage", placeStage] }),
  choosing: () => ({ sheet: adding ? addForm : castSheet }),
  ready: readyHud,
  retake: readyHud,
  countdown: () => ({
    title: `To stop, ${settings.holdS > 0 ? "press and hold" : "tap"} in this area`,
    text: playingAlong(),
    main: ["no", "Cancel", () => step("back")],
  }),
  recording: () => ({}),
  reviewing: () => ({
    title: problem ? "Not saved" : `${role.name}, ${seconds(draft.take.lengthS)}`,
    text: problem || `Not kept yet.${another()}`,
    bad: Boolean(problem),
    undo: !problem && dropped.length && bringBack,
    main: ["yes", "Keep", keep],
    left: { text: "Retake", run: () => drop("retake") },
  }),
  saving: () => ({ title: `${role.name}, ${seconds(draft.take.lengthS)}`, text: "Being saved.", main: ["wait", "Saving"] }),
  kept: () => ({
    title: "Saved",
    text: `${label(scene.entries.at(-1))} is in the scene.`,
    main: ["next", "Next character", () => step("characters")],
    right: toTakes(),
  }),
  recovering: () => ({
    title: `${role.name}: ${seconds(draft.take.lengthS)} are safe`,
    text: `${draft.reason}${another()}`,
    undo: dropped.length && bringBack,
    main: ["play", "Look at it", lookAtCutOff],
    left: { text: "Discard", run: () => drop("discard") },
  }),
  takes: () => ({
    sheet: takesSheet,
    title: problem ? "Not exported" : scene.deleted ? `${label(scene.deleted)}: deleted` : "",
    text: problem,
    bad: Boolean(problem),
    undo: !problem && scene.deleted && (() => change("undo", scene.deleted, scene.undo)),
    main: scene.entries.length ? ["play", "Play the scene", playScene] : null,
    right: scene.entries.length ? { text: "Export", run: exportPlay } : null,
  }),
  playing: () => ({ main: ["stop", "Stop", () => step("stop")] }),
  exporting: () => ({ title: "Export", text: "The scene is being written to one file.", main: ["wait", "Exporting"] }),
  exported: () => ({ title: "The scene is ready", text: `${file} (this prototype writes no real file)`, main: ["yes", "Done", () => step("done")] }),
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const button = (props, ...children) => el("button", { type: "button", ...props }, ...children);
function dot(r) {
  const node = el("i", { className: "dot" });
  node.style.background = colourOf(r);
  return node;
}
const heading = (text, close) =>
  el("header", {}, el("h2", {}, text), ...(close ? [button({ innerHTML: icon("no"), ariaLabel: "Close", onclick: close })] : []));

function castSheet() {
  const cards = scene.roles.map((r) => {
    const n = scene.of(r).length;
    const note = n ? `${n} take${n > 1 ? "s" : ""}` : small(r) ? "The phone is its head" : "No take yet";
    return button({ className: "card", onclick: settled(() => choose(r)) }, dot(r), el("b", {}, r.name), el("small", {}, note));
  });
  const add = button({ className: "card add", onclick: () => setAdding(true) }, el("b", {}, "Add a character"));
  return [heading("Who do you play?", role && (() => step("back"))), el("div", { className: "cards" }, ...cards, add)];
}
function addForm() {
  const name = el("input", { name: "name", required: true, maxLength: 20, autocomplete: "off", placeholder: "Such as: Old queen" });
  const figures = Object.entries(CHARACTERS).map(([figure, c], i) =>
    el("label", { className: "card" }, el("input", { type: "radio", name: "figure", value: figure, checked: i === 0 }), dot({ figure }), el("b", {}, c.name)),
  );
  const form = el(
    "form",
    {},
    el("label", { className: "name" }, "Name", name),
    el("p", {}, "Which figure?"),
    el("div", { className: "cards" }, ...figures),
    el("button", { className: "wide" }, "Add and play"),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    const called = name.value.trim();
    if (called) choose(scene.addRole(called, new FormData(form).get("figure")), "add");
  };
  return [heading("New character", () => setAdding(false)), form];
}
function takeRow(entry) {
  const used = scene.inScene(entry);
  return el(
    "div",
    { className: "take" },
    button(
      { ariaPressed: String(used), onclick: () => used || change("use", entry, () => scene.use(entry)) },
      el("b", {}, `Take ${entry.n}`),
      ` ${seconds(entry.take.lengthS)}`,
      el("small", {}, used ? "In the scene" : "Use this one"),
    ),
    button({ innerHTML: icon("bin"), ariaLabel: `Delete ${label(entry)}`, onclick: settled(() => change("delete", entry, () => scene.remove(entry))) }),
  );
}
function takesSheet() {
  const groups = scene.roles
    .filter((r) => scene.of(r).length)
    .map((r) => el("section", {}, el("h3", {}, dot(r), r.name), ...scene.of(r).map(takeRow)));
  return [heading("Takes", () => step("back")), ...(groups.length ? groups : [el("p", {}, "No takes.")])];
}

const settled = (run) => () => void (performance.now() - changedAt > SETTLE_MS && run());

function side(node, what) {
  node.style.visibility = what ? "" : "hidden";
  node.replaceChildren();
  node.ariaLabel = what?.name ?? null;
  node.onclick = what ? settled(what.run) : null;
  if (!what) return;
  if (what.dot) node.append(dot(role));
  if (what.badge !== undefined) node.append(el("b", {}, String(what.badge)));
  node.append(el("span", {}, what.text));
}

function render() {
  const { state } = flow;
  const hud = HUD[state]();
  const [picture, text, run] = hud.main ?? [];
  const main = $("#main");
  main.hidden = !picture;
  main.className = picture ?? "";
  main.disabled = !run;
  main.onclick = run ? settled(run) : null;
  main.querySelector("i").innerHTML = picture ? icon(picture) : "";
  main.querySelector("span").textContent = text ?? "";
  side($("#left"), hud.left);
  side($("#right"), hud.right);

  $(".dock").hidden = !hud.title && !hud.main;
  $("#say").hidden = !hud.title;
  $("#say").classList.toggle("bad", Boolean(hud.bad));
  $("#say b").textContent = hud.title ?? "";
  $("#say span").textContent = hud.text ?? "";
  $("#say button").hidden = !hud.undo;
  $("#say button").onclick = hud.undo ? settled(hud.undo) : null;
  $("#sheet").hidden = !hud.sheet;
  $("#sheet").replaceChildren(...(hud.sheet?.() ?? []));

  const taking = state === "countdown" || state === "recording";
  $("#rec").hidden = state !== "recording";
  $("#rec b").textContent = role?.name ?? "";
  $("#count").hidden = state !== "countdown";
  $("#stop").hidden = !taking;
  $("#stop").ariaLabel = settings.holdS > 0 ? "Hold to stop" : "Stop";
  $("#settings").hidden = taking;
  if (taking) $("#settings").open = false;
}

// ---- the stop area: a hold ends the take, a brush does nothing ----
function endHold() {
  clearTimeout(hold);
  hold = null;
  $("#ring").hidden = true;
}
function beginHold(x, y) {
  if (flow.state !== "recording" || hold) return;
  // The take ends where the hold began, so the press itself is not in it.
  const lengthS = player.time;
  hold = setTimeout(() => endTake("stop", lengthS), settings.holdS * 1000);
  $("#ring").style.cssText = `left:${x}px;top:${y}px;--hold:${settings.holdS}s`;
  $("#ring").hidden = false;
}
onHold($("#stop"), beginHold, endHold, room.look);
addEventListener("keydown", (e) => {
  // Space anywhere, or Enter on the button itself: held as long as a finger.
  if ((e.key !== " " && !(e.key === "Enter" && e.target === $("#stop"))) || flow.state !== "recording") return;
  e.preventDefault();
  if (!e.repeat) beginHold(innerWidth / 2, innerHeight * 0.8);
});
addEventListener("keyup", (e) => void ([" ", "Enter"].includes(e.key) && endHold()));

// A call or another app in front: a take keeps what it has, a countdown stops.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (flow.state === "recording") endTake("interrupt");
  else if (flow.state === "countdown") step("interrupt", role.name);
});

for (const input of document.querySelectorAll("#settings input")) {
  const read = () => {
    settings[input.name] = Number(input.value);
    input.previousElementSibling.textContent = `${input.value} s`;
  };
  input.addEventListener("input", read);
  read();
}

room.onFrame((dt) => {
  const { state } = flow;
  const ended = player.tick(dt);
  if (state === "placing") {
    const point = room.groundAhead();
    room.setReticle(point);
    $("#main").disabled = !point;
  } else if (state === "countdown") {
    countS -= dt;
    $("#count").textContent = String(Math.max(1, Math.ceil(countS)));
    if (countS <= 0) startTake();
  } else if (state === "recording") {
    const leftS = settings.longestS - player.time;
    $("#rec time").textContent = clock(player.time) + (leftS < 10 ? `, ends at ${clock(settings.longestS)}` : "");
    if (leftS <= 0) endTake("timeout", settings.longestS);
  } else if (ended && state === "playing") {
    step("done");
  } else if (ended) {
    player.play(0, draft.take.lengthS); // a review goes round until it is decided
  }
  cast.show(player.on(), player.time, dt, room.camera.position);
});

if (start.interrupted) {
  room.setStage(start.stage);
  draft = { role: roleOf(start.interrupted.take), ...start.interrupted };
  showDraft(true);
}
render();
