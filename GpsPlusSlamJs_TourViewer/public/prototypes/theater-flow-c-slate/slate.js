// Theater flow C: the slate. It stands between takes and names the scene, the
// character and the take; each of its three fields opens the one place where
// that is changed. `go` is the only way to another state.
import { createCast } from "../theater-flow-shared/cast.js";
import { EYES, mountRoom } from "../theater-flow-shared/fake-room.js";
import { CHARACTERS, createPlayer, createTake, exportScene, saveTake, startingScene, takeFrame } from "../theater-flow-shared/fake-takes.js";
import { createFlowLog } from "../theater-flow-shared/flow-log.js";
import { createBoard, SECTIONS } from "./board.js";

const $ = (selector) => document.querySelector(selector);
const card = $("#card");
const rec = $("#rec");
const cut = $("#rec .cut");
const settings = $("#settings");

const start = startingScene();
const flow = createFlowLog({ variant: "c", start: start.interrupted ? "recovering" : "placing" });
const room = mountRoom();
const cast = createCast(room.scene);
const player = createPlayer();
const board = createBoard();
/** The timings of the settings drawer. */
const knobs = { countdownS: 3, holdS: 0.6, limitS: 45 };

/** What the slate says now, beside the takes on the board. */
const now = {
  section: 1,
  role: null,
  stage: start.stage,
  pending: null, // the take that is not decided yet: { take, reason? }
  picked: null, // the number of the take looked at
  place: null, // where the running take began
  left: 0, // of the countdown, seconds
  file: null, // the last export, until a take changes
  fault: "",
  enteredAt: 0,
  heldSince: null,
};
/** The takes shown in the room, each in its last pose until its `untilS`, and
 *  when to begin again (0: never). */
let shown = [];
let loopS = 0;

const nameOf = (role) => CHARACTERS[role].name;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const others = () => board.cut(now.section, now.role);
const entries = () => board.list(now.section, now.role);
const pickedEntry = () => entries().find((e) => e.number === now.picked);
const used = () => board.best(now.section, now.role);
const next = () => board.nextNumber(now.section, now.role);

/** A take as the board holds it: it ends with a closed mouth, since a figure
 *  stands in its last pose until its scene ends. */
const closed = (take) => ({ ...take, levels: take.levels.with(-1, 0) });

/** The scene's other takes stand where they begin. */
function standBy() {
  shown = others().map((o) => o.take);
  loopS = 0;
  player.pause();
  player.seek(0);
}
/** Plays `take` with the others of its scene, over and over, from its front. */
function watchTake(take) {
  shown = [...others().map((o) => o.take), take];
  loopS = Math.max(...shown.map((t) => t.lengthS)) + 1;
  player.play(0, loopS);
  room.watch(takeFrame(take));
}

// ---- the card's parts ----
const PICTURES = {
  king: '<path d="M8 38 4 12l12 10L26 6l10 16 12-10-4 26z"/>',
  jester: '<path d="M26 14C14 4 4 14 5 32l9-8 4 14h16l4-14 9 8C48 14 38 4 26 14z"/><circle cx="5" cy="36" r="4"/><circle cx="47" cy="36" r="4"/>',
  squirrel: '<path d="M30 44H12c-1-8 2-13 8-15-6-1-9-5-8-10l3-9 5 5c6 1 9 5 9 10 3-1 3-4 1-8C27 8 34 2 41 6c9 5 8 18 0 23-5 4-5 9-5 15z"/>',
};
const field = (label, value, action) =>
  action
    ? `<button type="button" data-do="${action}"><small>${label}</small><strong>${value}</strong></button>`
    : `<div><small>${label}</small><strong>${value}</strong></div>`;
/** The slate's face. `open` makes its fields doors to where they change. */
const slate = (number, { open = false, shut = false } = {}) => `<div class="stick${shut ? " shut" : ""}"></div>
  <div class="fields">
    ${field("Scene", now.section, open && "sections")}
    ${field("Role", nameOf(now.role), open && "roles")}
    ${field("Take", number, open && entries().length > 0 && "takes")}
  </div>`;
const say = (text) => (now.fault ? `<p class="fault" role="alert">${now.fault}</p>` : `<p>${text}</p>`);
const acts = (...buttons) => `<div class="acts">${buttons.join("")}</div>`;
const act = (label, action, more = "") => `<button type="button" class="primary ${more}" data-do="${action}">${label}</button>`;
const quiet = (label, action) => `<button type="button" class="quiet" data-do="${action}">${label}</button>`;
const close = '<button type="button" class="close" data-do="back" aria-label="Back to the slate">&times;</button>';
const busy = (label) => `<button type="button" class="primary busy" disabled>${label}</button>`;

function readySlate(lead = "") {
  const along = others().map((o) => `${nameOf(o.role)}, take ${o.number}`);
  const words = [lead, along.length > 0 ? `Plays along: ${along.join("; ")}.` : "Nobody plays along yet."];
  if (now.role === "squirrel") words.push("Hold the phone at the squirrel's own height.");
  if (entries().length > 0) words.push("The ring marks where the last take began.");
  return slate(next(), { open: true }) + say(words.join(" ")) + acts(act("Record", "record", "record"));
}
function decision() {
  const { take, reason } = now.pending;
  const words = reason ? `${reason} The first ${clock(take.lengthS)} are safe.` : `${clock(take.lengthS)} long. A retake only strikes it out.`;
  const choice = flow.state === "saving" ? [busy("Saving the take")] : [act(reason ? "Keep what there is" : "Keep", "keep"), quiet("Retake", "retake")];
  return slate(next(), { shut: true }) + say(words) + acts(...choice);
}
function castSheet() {
  const inPlay = board.roles();
  const cards = Object.entries(CHARACTERS).map(
    ([role, { name, sizeM, colour }]) => `<button type="button" data-do="choose" data-value="${role}">
      <svg viewBox="0 0 52 48" fill="${colour}" stroke="#f4f0e4" stroke-width="2" stroke-linejoin="round" aria-hidden="true">${PICTURES[role]}</svg>
      <b>${name}</b><small>${inPlay.includes(role) ? "in the play" : `add, ${sizeM < 1 ? `${sizeM * 100} cm` : `${sizeM} m`}`}</small></button>`,
  );
  return `<h1>Who do you play in scene ${now.section}?${now.role ? close : ""}</h1><div class="cast">${cards.join("")}</div>`;
}
function takesSlate() {
  const picked = pickedEntry();
  const isUsed = picked.number === used();
  const tags = entries().map((e) => {
    const [mark, words] = e.struck ? ["struck", ", struck out"] : e.number === used() ? ["used", ", in the play"] : ["", ""];
    return `<button type="button" class="${mark}" data-do="pick" data-value="${e.number}" aria-pressed="${e === picked}" aria-label="Take ${e.number}${words}">${e.number}</button>`;
  });
  let words = "kept, not in the play.";
  let choice = [act(`Use take ${picked.number}`, "use"), quiet("Delete", "delete")];
  if (picked.struck) {
    words = "struck out, not in the play.";
    choice = [act(`Bring take ${picked.number} back`, "undo")];
  } else if (isUsed) {
    words = "circled, so it is in the play.";
    choice = [act("Back to the slate", "back"), quiet("Delete", "delete")];
  }
  return `${slate(picked.number, { shut: true })}<div class="tags">${tags.join("")}${isUsed ? "" : close}</div>
    ${say(`Take ${picked.number}, ${clock(picked.take.lengthS)}: ${words}`)}${acts(...choice)}`;
}
function playSheet() {
  const { state } = flow;
  const rows = SECTIONS.map((n) => {
    const who = board.cut(n).map((c) => `${nameOf(c.role)} ${c.number}`);
    return `<li><button type="button" data-do="section" data-value="${n}" aria-current="${n === now.section}" ${state === "exporting" ? "disabled" : ""}>
      <b>Scene ${n}</b><span class="${who.length > 0 ? "" : "none"}">${who.join(", ") || "no takes yet"}</span>
      <span>${who.length > 0 ? clock(board.sectionLength(n)) : ""}</span></button></li>`;
  });
  const any = board.roles().length > 0;
  let choice = any ? [act("Export the play", "export"), quiet("Watch", "watch")] : [];
  if (state === "exporting") choice = [busy("Writing the file")];
  if (state === "exported") choice = [act("Back to the slate", "back")];
  const words = now.file ? `Exported: ${now.file}` : `Tap a scene to work on it.${any ? " The export holds the circled takes." : ""}`;
  return `<h1>The play${state === "sections" ? close : ""}</h1><ol class="scenes">${rows.join("")}</ol>${say(words)}${acts(...choice)}`;
}

/** What the card shows in each state; without an entry there is no card. */
const CARDS = {
  placing: () => say("Point the phone at the floor: the ring becomes the middle of your stage, for every take. Here, drag to look and use two fingers to walk.") + acts(act("Put the stage here", "place")),
  choosing: castSheet,
  ready: () => readySlate(),
  retake: () => readySlate(`Take ${entries().at(-1).number} is struck out.`),
  kept: () => slate(used(), { open: true, shut: true }) + say(`Take ${used()} is saved and in the play.`) + acts(act("Next role", "roles"), quiet("Another take", "again")),
  countdown: () => slate(next()) + acts(`<b class="count" role="timer">${Math.ceil(now.left)}</b>`, quiet("Not yet", "back")),
  reviewing: decision,
  recovering: decision,
  saving: decision,
  takes: takesSlate,
  sections: playSheet,
  exporting: playSheet,
  exported: playSheet,
  playing: () => '<h1 class="where"></h1>' + acts(act("Stop", "back")),
};
/** States whose card is a slate, and those in which it leaves room to watch. */
const SLATES = ["ready", "retake", "kept", "countdown", "reviewing", "recovering", "saving", "takes"];
const COMPACT = ["reviewing", "recovering", "saving", "takes"];

// ---- states ----
/** What a state sets up when it begins. */
const ENTER = {
  choosing: standBy,
  ready: standBy,
  retake: standBy,
  kept: standBy,
  sections: standBy,
  countdown() {
    now.left = knobs.countdownS;
    settings.open = false;
  },
  recording() {
    now.place = room.phone();
    player.play(0, knobs.limitS);
    rec.querySelector(".rec-role").textContent = nameOf(now.role);
    const along = others().map((o) => nameOf(o.role));
    rec.querySelector(".rec-with").textContent = along.length > 0 ? `with ${along.join(" and ")}` : "";
    navigator.vibrate?.(80);
  },
};
/** States in which the phone is the character's head. */
const ACTING = ["ready", "retake", "countdown", "recording"];
/** States in which `watch` holds the phone in front of a figure. */
const WATCHING = ["reviewing", "recovering", "saving", "takes", "playing"];

function go(to, event, detail = "", fault = "") {
  flow.go(to, event, detail);
  Object.assign(now, { fault, enteredAt: performance.now(), heldSince: null });
  if (!WATCHING.includes(to)) room.setEye(ACTING.includes(to) && now.role === "squirrel" ? EYES.low : EYES.stand);
  ENTER[to]?.();
  render();
}
function render() {
  const { state } = flow;
  rec.hidden = state !== "recording";
  card.hidden = !CARDS[state];
  card.className = `card ${SLATES.includes(state) ? "slate" : ""} ${COMPACT.includes(state) ? "compact" : ""}`;
  card.innerHTML = CARDS[state]?.() ?? "";
  // The card, not its button: a key still held must not press what comes next.
  card.focus({ preventScroll: true });
  room.setStage(state === "placing" ? null : now.stage);
  const last = now.role && entries().at(-1);
  room.setReticle(last && ["ready", "retake", "countdown"].includes(state) ? last.take.place : null);
  $("[data-do=moveStage]").disabled = !["choosing", "ready"].includes(state) || board.roles().length > 0;
}

function endTake(to, event, reason) {
  const lengthS = Math.max(0.5, player.time);
  now.pending = { take: closed(createTake({ character: now.role, lengthS, place: now.place })), reason };
  navigator.vibrate?.([40, 60, 40]);
  go(to, event, `${nameOf(now.role)}, ${lengthS.toFixed(1)} s`);
  watchTake(now.pending.take);
}
function look(event, number) {
  now.picked = number;
  go("takes", event, `take ${number}`);
  watchTake(pickedEntry().take);
}
/** Changes the take looked at, stays on it, and forgets the last file, which
 *  no longer holds the play. */
function change(event, method) {
  board[method](now.section, now.role, now.picked);
  now.file = null;
  go("takes", event, `take ${now.picked}`);
}

/** What each button does, by its `data-do`. */
const DO = {
  async place() {
    now.stage = room.groundAhead() ?? now.stage;
    go(now.role ? "ready" : "choosing", "place");
    $(".settings-note").textContent = await room.useTilt().then(
      () => "The phone's tilt turns the view.",
      (error) => error.message,
    );
  },
  roles: () => go("choosing", "open roles"),
  sections: () => go("sections", "open play"),
  takes: () => look("open takes", used() ?? entries().at(-1).number),
  choose(role) {
    now.role = role;
    cast.prepare([...others().map((o) => o.role), role]);
    go("ready", "choose", nameOf(role));
  },
  section(n) {
    now.section = Number(n);
    go("ready", "choose section", `scene ${n}`);
  },
  again: () => go("ready", "another take"),
  record: () => go("countdown", "record", `scene ${now.section}, ${nameOf(now.role)}, take ${next()}`),
  async keep() {
    const from = flow.state;
    const { take, reason } = now.pending;
    go("saving", reason ? "recover" : "keep");
    try {
      await saveTake(take);
    } catch (error) {
      go(from, "failed", error.message, `Not saved. ${error.message}`);
      return;
    }
    board.add(now.section, now.role, take);
    now.pending = now.file = null;
    go("kept", "done");
  },
  retake() {
    const { take, reason } = now.pending;
    board.add(now.section, now.role, take, { struck: true });
    now.pending = null;
    go("retake", reason ? "discard" : "retake");
  },
  pick: (number) => look("play", Number(number)),
  use: () => change("use take", "use"),
  delete: () => change("delete", "remove"),
  undo: () => change("undo", "restore"),
  async export() {
    go("exporting", "export");
    try {
      now.file = (await exportScene(board.play().takes)).name;
    } catch (error) {
      go("sections", "failed", error.message, `Not exported. ${error.message}`);
      return;
    }
    go("exported", "done", now.file);
  },
  watch() {
    const { takes, lengthS } = board.play();
    go("playing", "play", "the whole play");
    shown = takes;
    player.play(0, lengthS);
    // Far enough back for everyone, at the height of the tallest.
    const frames = takes.map(takeFrame);
    const mean = (key) => frames.reduce((sum, f) => sum + f[key], 0) / frames.length;
    const [x, z] = [mean("x"), mean("z")];
    const reachM = Math.max(...frames.map((f) => Math.hypot(f.x - x, f.z - z) + f.reachM));
    room.watch({ x, y: 0, z, yaw: frames[0].yaw, reachM, sizeM: Math.max(...frames.map((f) => f.sizeM)) });
  },
  back: () => go(flow.state === "playing" ? "sections" : "ready", "back"),
  moveStage: () => go("placing", "move stage"),
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-do]");
  // The second tap of a double tap must not answer the next question.
  if (!button || performance.now() - now.enteredAt < 350) return;
  void DO[button.dataset.do](button.dataset.value);
});

// ---- the end of a take: a short, deliberate hold ----
const hold = () => (now.heldSince ??= performance.now());
const release = () => (now.heldSince = null);
cut.addEventListener("pointerdown", (event) => {
  cut.setPointerCapture(event.pointerId);
  hold();
});
for (const type of ["pointerup", "pointercancel"]) cut.addEventListener(type, release);
cut.addEventListener("contextmenu", (event) => event.preventDefault());
addEventListener("keydown", (event) => {
  if (flow.state === "recording" && event.key === " " && !event.repeat) hold();
});
addEventListener("keyup", (event) => {
  if (event.key === " ") release();
});

// A call or another app hides the page: the take ends there, and waits.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (flow.state === "recording") endTake("recovering", "interrupt", "Something else took the phone and stopped the recording.");
  if (flow.state === "countdown") go("ready", "interrupt");
});

for (const input of settings.querySelectorAll("input")) {
  const read = () => {
    knobs[input.name] = Number(input.value);
    input.parentElement.querySelector("output").textContent = `${input.value} s`;
  };
  input.value = knobs[input.name];
  input.addEventListener("input", read);
  read();
}

// ---- every frame ----
const FRAME = {
  placing() {
    const spot = room.groundAhead();
    const button = card.querySelector(".primary");
    room.setReticle(spot);
    button.disabled = !spot;
    button.textContent = spot ? "Put the stage here" : "Point at the floor";
  },
  countdown(dt) {
    now.left -= dt;
    if (now.left <= 0) return go("recording", "countdown end");
    card.querySelector(".count").textContent = Math.ceil(now.left);
    card.querySelector(".stick").classList.toggle("shut", now.left < 0.25);
  },
  recording(dt, ended) {
    const left = knobs.limitS - player.time;
    rec.querySelector(".rec-time").textContent = left <= 5 ? `cuts in ${Math.ceil(left)}` : clock(player.time);
    const held = now.heldSince === null ? 0 : (performance.now() - now.heldSince) / 1000 / knobs.holdS;
    cut.style.setProperty("--held", Math.min(1, held));
    if (held >= 1) endTake("reviewing", "stop");
    else if (ended) endTake("reviewing", "timeout");
  },
  playing(dt, ended) {
    if (ended) return go("sections", "done");
    const scene = shown.find((take) => player.time < take.untilS)?.section;
    card.querySelector(".where").textContent = `Scene ${scene}`;
  },
};
room.onFrame((dt) => {
  const ended = player.tick(dt);
  if (ended && loopS > 0) player.play(0, loopS);
  FRAME[flow.state]?.(dt, ended);
  const t = player.time;
  cast.show(shown.filter((take) => take.startS <= t && t < (take.untilS ?? Infinity)), t, dt, room.camera.position);
});

if (start.interrupted) {
  const { take, reason } = start.interrupted;
  for (const kept of start.takes) board.add(now.section, kept.character, closed(kept));
  now.role = take.character;
  now.pending = { take: closed(take), reason };
  watchTake(now.pending.take);
}
render();
