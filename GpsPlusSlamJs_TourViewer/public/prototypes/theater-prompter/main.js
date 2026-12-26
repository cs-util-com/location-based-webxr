// The page: which screen is shown, the clock that drives the run, and what
// each tap does. The rules are in run.js, ear.js and pace.js, which are pure;
// here they meet the microphone, the speaker, the room and the screen.
import { createBackGuard } from "../theater-flow-shared/back-guard.js";
import { levelOf } from "./echo.js";
import { LISTEN_RATE, createEar } from "./ear.js";
import { FIGURES, LINES, PARTS, RECORDED, TITLE } from "./play.js";
import { createPrompterView, needOf } from "./prompter-view.js";
import { showResult, stop as stopScene } from "./result.js";
import { WAYS, createRun, knowsRate, nextOwn, reduce, roleOf, turnIn } from "./run.js";
import { audio, createSpeaker, loadVoices, now, openMicrophone } from "./sound.js";
import { $, PLACE_WORDS, WAY_WORDS, capital, cards, colourFor, counted, nameOf, radios } from "./words.js";

const TICK_MS = 40;
/** A tap so soon after a new line was meant for the one before. */
const SETTLE_S = 0.3;
/** Somebody who has said something and is quiet for so long may be stuck. */
const STUCK_S = 3.5;
/** The loudness that fills the level sign, over the room, dB. */
const FULL_DB = 40;

/** What the person has chosen; it stays while the page is open. */
const chosen = { who: "king", way: "waits", place: "top", echoCancellation: true, room: null };
/** What is open just now: devices, and the run through the play. */
let run = null;
let voices = {};
let speaker = null;
let mic = null;
let micProblem = null;
let ear = createEar();
let room = null;
let wakeLock = null;
let levelDb = -90;
let lineShown = "";
/** Loudness of the partner's voice in the microphone and of the own voice. */
let heardOf = { echo: [], own: [] };
const view = createPrompterView();

const recordedOne = () => RECORDED[chosen.who];
const waitingOne = () => Object.keys(FIGURES).find((who) => who !== chosen.who && who !== recordedOne());

function showScreen(name) {
  document.body.dataset.screen = name;
  for (const id of ["choose", "where", "result"]) $(`#${id}`).hidden = id !== name;
  $("#stage").hidden = name !== "stage";
  scrollTo(0, 0);
}

let toastTimer = 0;
function toast(text) {
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 5000);
}

/** Runs `work` while `button` says `busy`; one tap at a time. */
async function busily(button, busy, work) {
  if (button.ariaBusy === "true") return;
  const label = button.textContent;
  button.ariaBusy = "true";
  button.textContent = busy;
  try {
    await work();
  } finally {
    button.ariaBusy = "false";
    if (button.textContent === busy) button.textContent = label;
  }
}

// ---- who ----

function drawChoose() {
  $("#play-title").textContent = TITLE;
  const options = Object.entries(FIGURES).map(([who, { name, about }]) => {
    const own = LINES.filter((l) => l.who === who).length;
    return { value: who, who, name, about: `${about} ${capital(counted(own, "line"))}.` };
  });
  cards($("#figures"), options, chosen.who, (who) => {
    chosen.who = who;
    drawChoose();
  });
  $("#already").textContent =
    `The ${nameOf(recordedOne())} is already recorded, with a computer's voice: you hear it. ` +
    `The ${nameOf(waitingOne())} is not recorded yet: those lines pass silently.`;
}

$("#to-room").addEventListener("click", () =>
  busily($("#to-room"), "Asking for the microphone ...", async () => {
    audio();
    speaker ??= createSpeaker();
    const lines = LINES.filter((l) => l.who === recordedOne());
    voices = await loadVoices(lines).catch(() => ({}));
    if (Object.keys(voices).length === 0) toast("The recorded voice could not be loaded. Its lines pass silently.");
    await openMic();
    await drawWhere();
    showScreen("where");
  }),
);

// ---- the microphone ----

/** One after the other: two at once would leave the first one open. */
let micIsOpen = Promise.resolve();
const openMic = () => (micIsOpen = micIsOpen.then(reopenMic));
async function reopenMic() {
  mic?.close();
  mic = null;
  micProblem = null;
  ear = createEar();
  try {
    mic = await openMicrophone({ echoCancellation: chosen.echoCancellation, onFrame: hearFrame, onLost: loseMic });
  } catch (error) {
    micProblem = error.message;
  }
}

function hearFrame(t, db) {
  levelDb = db;
  const isEcho = speaker?.isOnAt(t) ?? false;
  const isMine = run?.phase === "line" && roleOf(run, run.lines[run.at]) === "own";
  if (isEcho && !isMine) heardOf.echo.push(db);
  // Before anything was measured, only a voice close to the phone counts.
  ear.hear(t, db, isEcho ? (levelOf(heardOf.echo.slice(-500), 0.95) ?? -35) : null);
  if (isMine && !isEcho && ear.isSpeaking) heardOf.own.push(db);
}

function loseMic() {
  micProblem = "The microphone was taken away.";
  if (run && run.way === "waits") run = reduce(run, { type: "way", way: "tap" });
  toast("The microphone is gone. Tap when you have said a line.");
  if (document.body.dataset.screen === "where") {
    mic = null;
    void drawWhere();
  }
}

const hasMic = () => mic !== null && micProblem === null;
const wayNow = () => (chosen.way === "waits" && !hasMic() ? "tap" : chosen.way);
const loudness = () => Math.max(0, Math.min(1, (levelDb - (ear.roomDb ?? -70) - 6) / FULL_DB));

// ---- where ----

let arIsHere = false;
async function drawWhere() {
  const stage = await import("./stage.js").catch(() => null);
  arIsHere = stage !== null && (await stage.isArHere());
  const noFigure = stage ? undefined : "Needs the network.";
  const hasTouch = matchMedia("(pointer: coarse)").matches;
  chosen.room ??= arIsHere ? "ar" : hasTouch ? "camera" : "drawn";
  drawRooms(noFigure);
  const isOpen = hasMic();
  $("#mic p").textContent = isOpen
    ? "The microphone is on. Say a few words: the bar moves."
    : `${micProblem} You can act without it: tap when you have said a line. There is no recording then.`;
  $("#mic-level").hidden = !isOpen;
  $("#mic-again").hidden = isOpen;
}

function drawRooms(noFigure) {
  const partner = `the ${nameOf(recordedOne())}`;
  const options = [
    { value: "ar", name: "Here, in AR", about: `You see your room, with ${partner} in it.`, why: noFigure ?? (arIsHere ? undefined : "This device or browser has no AR.") },
    { value: "camera", name: "Here, camera only", about: "You see your room, without a figure." },
    { value: "drawn", name: "In a drawn room", about: `To try it at a desk. Drag to look around.`, why: noFigure },
  ];
  if (options.find((o) => o.value === chosen.room).why) chosen.room = "camera";
  cards($("#rooms"), options, chosen.room, (value) => {
    chosen.room = value;
    drawRooms(noFigure);
  });
  $("#begin").textContent = chosen.room === "ar" ? "Start AR" : "Go to the stage";
}

$("#mic-again").addEventListener("click", () => busily($("#mic-again"), "Asking ...", async () => { await openMic(); await drawWhere(); }));
$("#to-choose").addEventListener("click", () => {
  mic?.close();
  mic = null;
  showScreen("choose");
});

$("#begin").addEventListener("click", () =>
  busily($("#begin"), "Starting ...", async () => {
    $("#room-trouble").hidden = true;
    guardBack();
    await micIsOpen;
    try {
      room = await openRoom(chosen.room);
    } catch (error) {
      $("#room-trouble").textContent = `${ROOM_TROUBLE[chosen.room]} (${error.name})`;
      $("#room-trouble").hidden = false;
      return;
    }
    beginRun();
  }),
);

const ROOM_TROUBLE = {
  ar: "AR did not start. Try again, or take the camera only.",
  camera: "The camera did not open. Allow it for this page, or take the drawn room.",
  drawn: "The drawn room could not be made here. Take the camera only.",
};

/** Opens the chosen room; what it gives closes it. */
async function openRoom(kind) {
  document.body.dataset.room = kind;
  if (kind === "camera") {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    $("#camera").srcObject = stream;
    $("#camera").hidden = false;
    return {
      close() {
        for (const track of stream.getTracks()) track.stop();
        $("#camera").hidden = true;
      },
    };
  }
  const stage = await import("./stage.js");
  const levelNow = () => speaker?.level ?? 0;
  if (kind === "drawn") {
    stage.openDrawnRoom(recordedOne(), levelNow);
    return { close() {} };
  }
  let isOver = false;
  $("#stage").hidden = false;
  const ar = await stage.openAr({
    root: $("#page"),
    character: recordedOne(),
    levelNow,
    onFloor: drawPlacing,
    onPlaced: () => placed(),
    onEnd() {
      // The phone's own back gesture leaves AR as well.
      if (!isOver && document.body.dataset.screen === "stage") endHere();
    },
  });
  return {
    close() {
      isOver = true;
      void ar.close();
    },
    skip: ar.skip,
  };
}

// ---- on the stage ----

let isPlacing = false;
let placingTimer = 0;

function beginRun() {
  const voiceS = Object.fromEntries(Object.entries(voices).map(([index, b]) => [index, b.duration]));
  run = createRun({ lines: LINES, who: chosen.who, voiceS, way: wayNow() });
  heardOf = { echo: [], own: [] };
  mic?.record();
  isPlacing = chosen.room === "ar";
  showScreen("stage");
  $("#no-floor").hidden = true;
  if (isPlacing) {
    drawPlacing(false);
    placingTimer = setTimeout(() => ($("#no-floor").hidden = !isPlacing), 12000);
  }
  stayAwake();
  draw();
}

/** The phone takes this back whenever the page is out of sight. */
function stayAwake() {
  if (wakeLock && !wakeLock.released) return;
  navigator.wakeLock?.request("screen").then((lock) => {
    wakeLock = lock;
    if (!run) void lock.release();
  }, () => {});
}

function drawPlacing(hasFloor) {
  if (!isPlacing) return;
  $("#hint").hidden = false;
  const words = hasFloor
    ? `Tap the floor where the ${nameOf(recordedOne())} should stand`
    : "Move the phone slowly and look at the floor";
  if ($("#hint").textContent !== words) $("#hint").textContent = words;
}

function placed() {
  isPlacing = false;
  clearTimeout(placingTimer);
  $("#hint").hidden = $("#no-floor").hidden = true;
  draw();
}
$("#no-floor").addEventListener("click", () => {
  room?.skip?.();
  placed();
});

function drawCard() {
  const isShown = run.phase === "part" && !isPlacing;
  if ($("#card").hidden === !isShown) return;
  $("#card").hidden = !isShown;
  if (!isShown) return;
  const line = run.lines[run.at];
  const part = PARTS[line.part];
  const mine = run.lines.filter((l) => l.part === line.part && l.who === run.who);
  colourFor($("#card"), run.who);
  $("#card-part").textContent = `Part ${line.part + 1} of ${PARTS.length}. You are the ${nameOf(run.who)}, with ${counted(mine.length, "line")}.`;
  $("#card-title").textContent = part.title;
  $("#card-about").textContent = part.about;
  const opens = line.who === run.who;
  const turn = opens ? null : turnIn({ ...run, phase: "line", beganS: 0 }, 0);
  const lead = opens ? "You begin with" : `The ${nameOf(line.who)} begins. After about ${Math.round(turn.seconds)} s you say`;
  const quote = document.createElement("q");
  quote.textContent = nextOwn(run, run.at).text.replace(/\s*\(pause[^)]*\)/g, " ...");
  $("#card-first").replaceChildren(lead, quote);
  $("#card-ways").textContent = `Goes on: ${WAY_WORDS[run.way].name.toLowerCase()}. Text: ${PLACE_WORDS[chosen.place].name.toLowerCase()}.`;
  $("#start-part").textContent = line.part === 0 ? "Start" : `Start part ${line.part + 1}`;
}

/** What changes with a new line: the voice from the speaker, the ear. */
function enterLine() {
  const key = run.phase === "line" ? `${run.at} ${run.beganS}` : run.phase;
  if (key === lineShown) return;
  lineShown = key;
  if (run.phase !== "line") return;
  const line = run.lines[run.at];
  const role = roleOf(run, line);
  if (role === "voiced") speaker.say(voices[line.index], run.beganS);
  if (role !== "own") return;
  const next = run.lines[run.at + 1];
  const needS = needOf(run, line, knowsRate(run) ? undefined : LISTEN_RATE);
  ear.listen({ needS, isCut: next?.cutsIn === true && next.part === line.part });
}

function act(type, more = {}) {
  const isMine = run?.phase === "line" && roleOf(run, run.lines[run.at]) === "own";
  const next = reduce(run, { type, now: now(), heard: isMine && hasMic() ? ear.heard : null, ...more });
  if (next === run) return;
  run = next;
  // A voice that ends by itself rings out; one that is left or stopped ends.
  if (["next", "back", "pause"].includes(type)) speaker.hush();
  enterLine();
  draw();
}

function draw() {
  if (run.phase === "done") return finish();
  document.body.dataset.place = chosen.place;
  drawCard();
  const { heard } = ear;
  const isStuck = heard !== null && now() - heard.toS > STUCK_S;
  view.draw({ run, now: now(), heard: heard && { ...heard, needS: ear.needS }, level: loudness(), isStuck });
}

setInterval(() => {
  const { screen } = document.body.dataset;
  if (screen === "where") {
    $("#mic-level i").style.transform = `scaleX(${loudness().toFixed(2)})`;
    $("#mic-level").classList.toggle("speaks", loudness() > 0.1);
  }
  if (screen !== "stage" || !run || isPlacing) return;
  const isMine = run.phase === "line" && roleOf(run, run.lines[run.at]) === "own";
  if (isMine && run.way === "waits" && ear.isOver) act("said");
  else act("tick");
  if (run && document.body.dataset.screen === "stage") draw();
}, TICK_MS);

const isSettled = () => run.phase === "line" && now() - run.beganS > SETTLE_S;
const goOn = () => isSettled() && act("next");
$("#go").addEventListener("click", goOn);
$("#now").addEventListener("click", goOn);
$("#after").addEventListener("click", goOn);
$("#before").addEventListener("click", () => act("back"));
$("#start-part").addEventListener("click", () => act("start"));
$("#stop").addEventListener("click", () => {
  act("pause");
  openSheet();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden || !run || !["line", "count"].includes(run.phase)) return;
  act("pause");
  openSheet();
});
addEventListener("keydown", (e) => {
  if (document.body.dataset.screen !== "stage" || !$("#sheet").hidden || e.target.closest?.("button")) return;
  if (e.key === " " || e.key === "Enter") goOn();
  if (e.key === "Backspace") act("back");
});

// ---- the one sheet ----

let opener = null;
function openSheet() {
  const isStopped = run?.phase === "paused";
  const isActing = document.body.dataset.screen === "stage";
  opener = document.activeElement;
  $("#sheet-title").textContent = isStopped ? "Stopped" : "Settings";
  $("#sheet-done").textContent = isStopped ? "Go on with this line" : "Done";
  $("#end-here").hidden = !isActing;
  // Before the first question nobody knows whether there is a microphone.
  const isAsked = document.body.dataset.screen !== "choose";
  const noMic = isAsked && !hasMic() ? "Needs the microphone." : undefined;
  const ways = WAYS.map((value) => ({ value, ...WAY_WORDS[value], why: value === "waits" ? noMic : undefined }));
  radios($("#ways"), "way", ways, isActing ? run.way : isAsked ? wayNow() : chosen.way, (way) => {
    chosen.way = way;
    if (run) run = reduce(run, { type: "way", way });
  });
  const places = Object.entries(PLACE_WORDS).map(([value, words]) => ({ value, ...words }));
  radios($("#places"), "place", places, chosen.place, (place) => (chosen.place = place));
  $("#cancel-echo").checked = chosen.echoCancellation;
  $("#cancel-echo").disabled = isActing;
  $("#cancel-echo ~ span small").textContent = isActing
    ? "Can be changed before you go to the stage."
    : "The browser takes the other figure's voice out of your recording.";
  $("#sheet").hidden = $("#veil").hidden = false;
  $("#sheet").focus();
}

function closeSheet() {
  $("#sheet").hidden = $("#veil").hidden = true;
  if (run) {
    // Another app or a call may have stopped both.
    audio();
    stayAwake();
  }
  if (run?.phase === "paused") act("resume");
  // The card names the settings.
  else if (document.body.dataset.screen === "stage") {
    $("#card").hidden = true;
    draw();
  }
  opener?.focus?.();
}
for (const button of document.querySelectorAll(".to-settings")) button.addEventListener("click", openSheet);
$("#sheet-done").addEventListener("click", closeSheet);
$("#veil").addEventListener("click", closeSheet);
$("#end-here").addEventListener("click", endHere);
$("#sheet").addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSheet();
  if (e.key !== "Tab") return;
  const stops = [...$("#sheet").querySelectorAll("input:not(:disabled), button:not([hidden])")];
  const edge = e.shiftKey ? stops[0] : stops.at(-1);
  if (document.activeElement !== edge) return;
  e.preventDefault();
  (e.shiftKey ? stops.at(-1) : stops[0]).focus();
});
$("#cancel-echo").addEventListener("change", async (e) => {
  chosen.echoCancellation = e.target.checked;
  if (document.body.dataset.screen !== "where") return;
  await openMic();
  await drawWhere();
});

// ---- the end ----

function closeStage() {
  $("#sheet").hidden = $("#veil").hidden = true;
  $("#prompter").hidden = $("#go").hidden = $("#stop").hidden = $("#card").hidden = $("#hint").hidden = true;
  isPlacing = false;
  clearTimeout(placingTimer);
  lineShown = "";
  speaker.hush();
  void wakeLock?.release();
  wakeLock = null;
  room?.close();
  room = null;
}

function endHere() {
  if (run?.attempts.some((a) => a.role === "own")) finish();
  else {
    leave();
    showScreen("choose");
  }
}

function leave() {
  mic?.close();
  mic = null;
  run = null;
  closeStage();
}

function finish() {
  const settings = mic?.settings ?? null;
  const roomDb = ear.roomDb;
  const recording = mic?.close() ?? null;
  mic = null;
  const done = run;
  run = null;
  closeStage();
  // Shown first: what is drawn to fit needs its width.
  showScreen("result");
  showResult({
    run: done,
    recording,
    voices,
    partner: recordedOne(),
    chosen: { ...chosen },
    micSettings: settings,
    levels: { echoDb: levelOf(heardOf.echo), ownDb: levelOf(heardOf.own), roomDb },
  });
}

$("#again").addEventListener("click", () => {
  stopScene();
  drawChoose();
  showScreen("choose");
});

// ---- the phone's back gesture ----

const guardBack = createBackGuard(() => {
  const { screen } = document.body.dataset;
  if (screen === "stage") {
    if (!$("#sheet").hidden) closeSheet();
    else {
      act("pause");
      openSheet();
    }
    return true;
  }
  if (screen === "where") $("#to-choose").click();
  else if (screen === "result") toast("Go back once more to leave. Your recording is gone then.");
  else history.back();
  return false;
});
$("#to-room").addEventListener("click", guardBack);
$("#result").addEventListener("click", guardBack);

document.body.dataset.place = chosen.place;
drawChoose();
