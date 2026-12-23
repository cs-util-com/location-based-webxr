// The flow of variant B: every state, what its dock offers, and the steps
// between them. The strip only draws and reports fingers (strip.js).
import { createCast } from "../theater-flow-shared/cast.js";
import {
  CHARACTERS,
  createPlayer,
  createTake,
  exportScene,
  saveTake,
  sceneLength,
  startingScene,
  takeFrame,
} from "../theater-flow-shared/fake-takes.js";
import { BENCH, EYES, mountRoom } from "../theater-flow-shared/fake-room.js";
import { createFlowLog } from "../theater-flow-shared/flow-log.js";
import { onHold, SETTLE_MS } from "../theater-flow-shared/thumb.js";
import { createHistory, freeFrom, replacedBy } from "./scene.js";
import { clock, createStrip } from "./strip.js";

const $ = (selector) => document.querySelector(selector);
const text = $(".dock p");
const acts = $(".acts");
const zone = $(".zone");
const rec = $(".rec");
const count = $(".count");
const settings = $(".settings");

const start = startingScene();
const flow = createFlowLog({
  variant: "b",
  start: start.interrupted ? "recovering" : "placing",
});
const room = mountRoom();
const cast = createCast(room.scene);
const scene = createHistory(start.takes);
const player = createPlayer(start.takes);

let stage = start.stage;
/** The character to play, and the take it replaces when it is played again. */
let character = start.interrupted?.take.character ?? null;
let againId = null;
/** The take just made, not kept yet; and those dropped since the last one was
 *  kept, to bring back. */
let draft = start.interrupted && {
  take: start.interrupted.take,
  againId: null,
};
let spares = [];
let pickedId = null;
/** The take being recorded: `{ character, startS, place }`. */
let live = null;
let countdownS = 0;
let press = null;
/** Why the last step failed or a take was cut off, shown until the next step. */
let reason = start.interrupted?.reason ?? "";
let fileName = "";
let changedAt = 0;

const setting = (name) => Number(settings.querySelector(`[name="${name}"]`).value);
const nameOf = (key) => CHARACTERS[key].name;
const the = (keys) => keys.map((key) => `the ${nameOf(key)}`).join(" and ");
const picked = () => scene.takes.find((take) => take.id === pickedId);
/** What plays along: nobody meets themselves, so none of the character's own. */
const others = () => scene.takes.filter((take) => take.character !== character);
/** The takes that a take from the play head on would replace, up to `lengthS`. */
const inTheWay = (lengthS) =>
  replacedBy(scene.takes, { character, startS: live?.startS ?? player.time, lengthS }, againId);

// ---- where the person stands ----

/** The last dropped take of the character. */
const spareOf = () => spares.findLast((s) => s.take.character === character)?.take;

/** Onto the character's mark, or to where `again` was acted. */
function toTheMark(again = spareOf()) {
  const marks = {
    // The king walks a circle; the jester stands outside it and faces it.
    king: { x: stage.x - 0.19, z: stage.z + 0.75, yaw: -2.2 },
    jester: { x: stage.x - 1.3, z: stage.z - 0.7, yaw: -2.2 },
    squirrel: { ...BENCH, yaw: Math.atan2(BENCH.x - stage.x, BENCH.z - stage.z) },
  };
  const small = CHARACTERS[character].sizeM < 1;
  room.standAt(again?.place ?? marks[character], small ? 0.14 : -0.11);
  room.setEye(small ? EYES.low : EYES.stand);
}

/** Back to where the whole stage can be seen, standing. */
const stepBack = () => room.watch({ x: stage.x, y: 0, z: stage.z, yaw: Math.PI, reachM: 0.5, sizeM: 1.7 });

// ---- the steps ----

/** Enters a state; everything on the screen follows from it. */
function go(to, event, detail) {
  if (to !== "takes") pickedId = null;
  flow.go(to, event, detail);
  changedAt = performance.now();
  render();
}

/** What a tap does: forgets the last failure, then does the step. */
const step =
  (run) =>
  (...args) => {
    if (performance.now() - changedAt <= SETTLE_MS) return;
    reason = "";
    run(...args);
  };

function place() {
  const point = room.groundAhead();
  if (!point) return;
  stage = point;
  go("choosing", "place");
  room.useTilt().then(
    () => ($(".tilt").textContent = "Turning with the phone is on."),
    (e) => ($(".tilt").textContent = e.message),
  );
}

function choose(next) {
  character = next;
  againId = null;
  player.pause();
  player.seek(freeFrom(scene.takes, character, player.time));
  toTheMark();
  go("ready", "choose", nameOf(character));
}

/** Closed strip, character set: `retake` while a take is being made again. */
function rest(event) {
  go(againId || spareOf() ? "retake" : "ready", event);
}

function record() {
  player.pause();
  // Making a figure stutters, so before the count, not in the take.
  cast.prepare([...new Set([...scene.takes.map((take) => take.character), character])]);
  countdownS = setting("countdownS");
  delete count.dataset.left; // it may still name who was played before
  go("countdown", "record", nameOf(character));
}

function beginTake() {
  live = { character, startS: player.time, place: room.phone() };
  go("recording", "countdown end", `from ${clock(player.time)}`);
  player.play(live.startS, Infinity);
}

/** Ends the take at the scene's time `endS`; nothing of it is thrown away. */
function endTake(event, endS = player.time) {
  const take = createTake({
    ...live,
    lengthS: Math.max(0.3, endS - live.startS),
  });
  live = press = null;
  draft = { take, againId };
  player.pause();
  if (event !== "interrupt") return review(event);
  // The phone was the figure's head, so it would stand in the camera.
  room.watch(takeFrame(take));
  go("recovering", event);
}

function review(event) {
  character = draft.take.character;
  againId = draft.againId;
  room.watch(takeFrame(draft.take));
  go("reviewing", event, `${nameOf(character)}, ${draft.take.lengthS.toFixed(1)} s`);
  player.play(draft.take.startS, draft.take.startS + draft.take.lengthS);
}

async function keep() {
  const { take } = draft;
  player.pause();
  go("saving", "keep");
  try {
    await saveTake(take);
  } catch (e) {
    reason = e.message;
    go("reviewing", "failed", "save");
    return;
  }
  scene.keep(take, draft.againId, `keep ${nameOf(take.character)}`);
  draft = againId = null;
  spares = [];
  // The next character answers this one, so the scene goes back to its start.
  player.seek(take.startS);
  stepBack();
  go("kept", "done");
}

function drop(event) {
  const { take } = draft;
  spares.push(draft);
  draft = null;
  player.pause();
  player.seek(take.startS);
  toTheMark(take);
  go("retake", event, nameOf(character));
}

/** Shows the take dropped last. One that waits for its decision goes to the
 *  far end of the row, so that asking again comes back to it. */
function bringBack() {
  const back = spares.pop();
  if (draft) spares.unshift(draft);
  draft = back;
  review("undo");
}

function retakePicked() {
  const take = picked();
  character = take.character;
  againId = take.id;
  player.pause();
  player.seek(take.startS);
  toTheMark(take);
  go("retake", "retake", nameOf(character));
}

function removePicked() {
  const take = picked();
  if (againId === take.id) againId = null;
  scene.remove(take.id, `delete ${nameOf(take.character)}`);
  pickedId = null;
  go("takes", "delete", nameOf(take.character));
}

async function exportAll() {
  player.pause();
  go("exporting", "export");
  try {
    fileName = (await exportScene(scene.takes)).name;
    go("exported", "done");
  } catch (e) {
    reason = e.message;
    go("takes", "failed", "export");
  }
}

function change(kind) {
  const label = scene[kind]();
  go("takes", kind, label);
}

// ---- what each state shows ----

const main = (label, run, more) => ({ label, run, look: "main", ...more });
const undoButtons = () => [
  scene.undoable && {
    label: `Undo ${scene.undoable}`,
    run: () => change("undo"),
  },
  scene.redoable && {
    label: `Redo ${scene.redoable}`,
    run: () => change("redo"),
  },
];

/** Offers the last dropped take, if there is one. */
const spareButton = () => {
  const last = spares.at(-1);
  return last && { label: draft ? "Bring back the dropped take" : `Bring back the ${nameOf(last.take.character)}'s take`, run: bringBack };
};

function readyView() {
  const from = `From ${clock(player.time)}`;
  const replaced = inTheWay(0.1);
  const along = [
    ...new Set(
      others()
        .filter((o) => o.startS + o.lengthS > player.time)
        .map((o) => o.character),
    ),
  ];
  const plays = along.length ? `, while ${the(along)} play${along.length > 1 ? "" : "s"}` : "";
  const old = replaced.length ? ` The old take stays until you keep the new one.` : "";
  return {
    text: `${from}${plays}.${old}`,
    acts: [
      main(`Record the ${nameOf(character)}`, record, { look: "main record" }),
      spareButton(),
    ],
  };
}

const VIEWS = {
  placing: () => ({
    text: room.groundAhead() ? "The ring is your stage. All takes share it." : "Point the phone at the floor.",
    acts: [main("Put the stage here", place, { disabled: !room.groundAhead() })],
  }),
  choosing: () => ({
    text: scene.takes.length ? "Who do you play next? Tap a name." : "Who do you play first? Tap a name.",
    acts: scene.takes.length ? undoButtons() : [{ label: "Move the stage", run: () => go("placing", "back") }],
  }),
  ready: readyView,
  retake: readyView,
  countdown: () => ({ text: "", acts: [] }),
  recording: () => ({ text: "", acts: [] }),
  reviewing: () => {
    const gone = replacedBy(scene.takes, draft.take, draft.againId).length;
    const old = gone ? ` It replaces ${gone === 1 ? "the old one" : `${gone} old ones`}.` : "";
    return {
      text: `The ${nameOf(character)}'s take, ${clock(draft.take.lengthS)}. Not kept yet.${old}`,
      acts: [main("Keep", keep), { label: "Retake", run: () => drop("retake") }, spareButton()],
    };
  },
  saving: () => ({
    text: "",
    acts: [main("Saving the take", null, { busy: true })],
  }),
  kept: () => ({
    text: `The ${nameOf(character)}'s take is saved.`,
    acts: [main("Next character", () => go("choosing", "next"))],
  }),
  takes: () => {
    const take = picked();
    if (take) {
      const span = `${clock(take.startS)} to ${clock(take.startS + take.lengthS)}`;
      return {
        text: `The ${nameOf(take.character)}'s take, ${span}`,
        acts: [main("Retake", retakePicked), { label: "Delete", run: removePicked }],
      };
    }
    return scene.takes.length
      ? {
          text: "Tap a take to change it, or a name to play it.",
          acts: [main("Export the scene", exportAll), ...undoButtons()],
        }
      : { text: "No takes. Tap a name to play it.", acts: undoButtons() };
  },
  recovering: () => ({
    text: `${reason} The ${nameOf(character)}'s take is safe up to there: ${clock(draft.take.lengthS)}.`,
    acts: [main("Watch it", () => review("recover")), { label: "Discard", run: () => drop("discard") }, spareButton()],
  }),
  exporting: () => ({
    text: "",
    acts: [main("Writing the file", null, { busy: true })],
  }),
  exported: () => ({
    text: `Your scene is saved.\n${fileName}`,
    acts: [main("Done", () => go("takes", "back"))],
  }),
};

const STILL = ["saving", "exporting", "exported", "recovering"];
const OPEN = ["choosing", "takes"];

function stripModel(state) {
  const taking = state === "countdown" || state === "recording";
  const fading = draft
    ? replacedBy(scene.takes, draft.take, draft.againId)
    : taking
      ? inTheWay(Infinity)
      : scene.takes.filter((o) => o.id === againId);
  const blocks = scene.takes.map((take) => ({
    take,
    look: take.id === pickedId ? "picked" : fading.includes(take) ? "fades" : "",
  }));
  if (draft) blocks.push({ take: draft.take, look: "draft" });
  const used = new Set(blocks.map((b) => b.take.character));
  const open = OPEN.includes(state);
  const lanes = Object.keys(CHARACTERS).map((key) => ({
    ...CHARACTERS[key],
    character: key,
    used: used.has(key),
    now: key === character,
  }));
  return {
    look: taking ? "line" : open ? "open" : STILL.includes(state) ? "still" : "thin",
    // Characters without a take are offered only where one is chosen.
    lanes: lanes.filter((lane) => open || lane.used || lane.now),
    blocks,
    live,
    // Nothing to close before a first character is set; a take that waits
    // for a decision comes first.
    canOpen: open ? character !== null : ["ready", "retake", "kept"].includes(state),
  };
}

/** What plays at the head right now: with the new take, without what it
 *  replaces. */
function heard(state) {
  if (draft) {
    const gone = replacedBy(scene.takes, draft.take, draft.againId);
    return [...scene.takes.filter((o) => !gone.includes(o)), draft.take];
  }
  if (state === "countdown" || state === "recording") return others();
  return scene.takes.filter((o) => o.id !== againId);
}

let shownActs = "";
function renderDock() {
  const view = VIEWS[flow.state]();
  const words = flow.state === "recovering" || !reason ? view.text : reason;
  const buttons = view.acts.filter(Boolean);
  if (text.textContent !== words) text.textContent = words;
  text.className = reason && flow.state !== "recovering" ? "bad" : "";
  // The text follows the play head; the buttons must not be replaced under a finger.
  const key = JSON.stringify([flow.state, pickedId, buttons]);
  if (key === shownActs) return;
  shownActs = key;
  acts.replaceChildren(
    ...buttons.map(({ label, run, look = "", busy = false, disabled = busy }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = look;
      b.textContent = label;
      b.disabled = disabled;
      b.setAttribute("aria-busy", String(busy));
      if (run) b.addEventListener("click", step(run));
      return b;
    }),
  );
}

const strip = createStrip($(".strip"), {
  seek(s) {
    player.pause();
    player.seek(s);
    // Only the words: a new strip would slip from under the dragging finger.
    renderDock();
  },
  select: step((id) => {
    pickedId = pickedId === id ? null : id;
    go("takes", pickedId ? "select" : "back");
  }),
  pick: step(choose),
  toggle: step(() => (OPEN.includes(flow.state) ? rest("back") : go("takes", "open"))),
  playPause() {
    if (player.playing) {
      player.pause();
      return;
    }
    const end = draft ? draft.take.startS + draft.take.lengthS : sceneLength(scene.takes);
    const from = draft ? draft.take.startS : 0;
    player.play(player.time >= end - 0.01 ? from : player.time, end);
    flow.go(flow.state, "play");
  },
});

function render() {
  const { state } = flow;
  player.setTakes(heard(state));
  $(".strip").hidden = state === "placing";
  strip.render(stripModel(state));
  room.setStage(state === "placing" ? null : stage);
  if (state !== "placing") room.setReticle(null);
  const taking = state === "countdown" || state === "recording";
  zone.hidden = !taking;
  zone.classList.toggle("counting", state === "countdown");
  zone.lastChild.textContent = state === "countdown" ? "Tap to cancel" : "Hold to end";
  count.hidden = state !== "countdown";
  rec.hidden = state !== "recording";
  if (taking) settings.open = false;
  renderDock();
}

// ---- ending a take: a hold anywhere in the lower part of the screen ----

// No SETTLE_MS here: it stops a second tap from answering the next question,
// and a tap ends no take. Ending one takes a finger that rests for all of holdS.
const pressDown = () => {
  if (flow.state === "recording") press ??= { at: performance.now(), sceneS: player.time };
};
const pressUp = () => {
  if (press) zone.lastChild.textContent = "Keep holding to end";
  press = null;
};
onHold(zone, pressDown, pressUp, room.look);
zone.addEventListener("keydown", (e) => (e.key === " " || e.key === "Enter") && pressDown());
zone.addEventListener("keyup", pressUp);
zone.addEventListener(
  "click",
  step(() => flow.state === "countdown" && rest("back")),
);

// A call, a locked screen or another app: the take so far waits for a decision.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  if (flow.state === "countdown") rest("interrupt");
  if (flow.state === "recording") {
    reason = "The recording stopped because the page was left.";
    endTake("interrupt");
  }
});

for (const input of settings.querySelectorAll("input")) {
  const show = () => (input.previousElementSibling.textContent = `${input.value} s`);
  input.addEventListener("input", show);
  show();
}

const RUN = {
  placing() {
    room.setReticle(room.groundAhead());
    renderDock();
  },
  countdown(dt) {
    countdownS -= dt;
    const left = Math.ceil(countdownS);
    if (countdownS <= 0) beginTake();
    else if (count.dataset.left !== String(left)) {
      count.dataset.left = left;
      count.innerHTML = `<b>${left}</b><span>You are the ${nameOf(character)}</span>`;
    }
  },
  recording() {
    const own = player.time - live.startS;
    const left = setting("longestS") - own;
    rec.firstChild.textContent = nameOf(character);
    rec.lastChild.textContent = left <= 5 ? `${clock(own)}, ends in ${Math.ceil(left)}` : clock(own);
    const held = press ? (performance.now() - press.at) / 1000 / setting("holdS") : 0;
    zone.style.setProperty("--held", Math.min(1, held));
    // The take ends where the thumb came down, not where the hold was long enough.
    if (held >= 1) endTake("stop", press.sceneS);
    else if (left <= 0) endTake("timeout");
  },
};

/** The first look, once the room knows the screen's shape: the stage, or down
 *  at a free spot of the floor, which a level camera would not find. */
let arrive = () => (stage ? stepBack() : room.watch({ x: 0, y: -0.5, z: -0.8, yaw: Math.PI, reachM: 0.6, sizeM: 1 }));

room.onFrame((dt) => {
  arrive?.();
  arrive = null;
  const ended = player.tick(dt);
  RUN[flow.state]?.(dt);
  if (["ready", "retake"].includes(flow.state) && (player.playing || ended)) renderDock();
  cast.show(player.on(), player.time, dt, room.camera.position);
  strip.frame(player.time, player.playing);
});

render();
