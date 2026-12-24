// The page: record a sentence, hear it in a loop, tune one voice a character,
// and compare the three methods. Its choices are plain data in `state`; every
// change of them ends in `draw` and `sound`.
import { createPlayer } from "./player.js";
import { decode, LONGEST_S, record } from "./mic.js";
import { METHODS } from "./render.js";
import { follow, pick, RANGES, READY, setPitch, setRough, setSize, startVoice, TEST_VOICES, words } from "./voice-model.js";
import { createWorkshop } from "./workshop.js";

const $ = (id) => document.getElementById(id);
const CAST = { squirrel: "Squirrel", king: "King", jester: "Jester" };
const WAYS = Object.keys(METHODS);
/** Quieter than this, nothing was said. */
const HEARD = 0.004;
const SHORTEST_S = 0.4;
/** Finished voices kept for one recording. */
const KEPT = 12;

const context = new AudioContext({ latencyHint: "interactive" });
const player = createPlayer(context);
const workshop = createWorkshop();

const state = {
  view: "start",
  who: "squirrel",
  voices: Object.fromEntries(Object.keys(CAST).map((c) => [c, startVoice()])),
  /** What plays now, and the recording before it. */
  now: null,
  last: null,
  held: false,
  compare: { open: false, voice: "squirrel", way: WAYS[0], best: {}, failed: new Set() },
};
let take = null;
/** A sentence is being read: no other may begin, or the page would leave it. */
let isComing = false;

// ---- what is to be heard ----

const keyOf = (method, { pitch, size, rough, tremble }) => [method, pitch, size, rough, tremble].join("/");
const testVoice = () => TEST_VOICES[state.compare.voice];
const chosen = () =>
  state.compare.open
    ? { method: state.compare.way, voice: testVoice() }
    : { method: WAYS[0], voice: state.voices[state.who] };

/** Makes a voice, or takes it from those already made. */
async function made(sentence, method, voice) {
  const key = keyOf(method, voice);
  const known = sentence.made.get(key);
  if (known) {
    // The one used last is given up last.
    sentence.made.delete(key);
    sentence.made.set(key, known);
    return known;
  }
  const { samples, ms } = await workshop.render(sentence.sound, method, voice);
  const answer = { buffer: player.hold(samples, sentence.sound.rate), msPerS: ms / sentence.seconds };
  sentence.made.set(key, answer);
  for (const old of sentence.made.keys()) {
    if (sentence.made.size <= KEPT) break;
    sentence.made.delete(old);
  }
  return answer;
}

let working = false;
let heard = null;
/** Brings what is heard to what is chosen. While one voice is being made only
 *  the newest wish waits, so a slider never queues up work. */
async function sound() {
  if (working) return;
  working = true;
  const slow = setTimeout(() => ($("busy").textContent = "Changing the voice"), 120);
  try {
    for (;;) {
      const sentence = state.now;
      if (!sentence) break;
      const { method, voice } = chosen();
      const wanted = { ...state.voices };
      try {
        const { buffer } = await made(sentence, method, voice);
        if (sentence !== state.now) continue;
        heard = { buffer, voices: wanted };
        if (!state.held) player.use(buffer);
        if (state.compare.open) state.compare.failed.delete(keyOf(method, voice));
      } catch (error) {
        console.warn("voice not made:", error);
        if (sentence !== state.now) continue;
        // The controls go back to what is really heard.
        if (state.compare.open) state.compare.failed.add(keyOf(method, voice));
        else state.voices = heard?.voices ?? state.voices;
        note("That voice could not be made. You still hear the one before.", { bad: true });
        draw();
        break;
      }
      const next = chosen();
      if (keyOf(next.method, next.voice) === keyOf(method, voice)) break;
    }
  } finally {
    clearTimeout(slow);
    $("busy").textContent = "";
    working = false;
  }
  if (state.compare.open) prepareWays();
  drawCompare();
}

let preparing = false;
/** Makes the other methods' voices ahead, so that switching is instant. */
async function prepareWays() {
  if (preparing) return;
  preparing = true;
  const sentence = state.now;
  for (const voice of [testVoice(), ...Object.values(TEST_VOICES)]) {
    for (const way of WAYS) {
      const key = keyOf(way, voice);
      if (!state.compare.open || sentence !== state.now) break;
      if (sentence.made.has(key) || state.compare.failed.has(key)) continue;
      try {
        await made(sentence, way, voice);
      } catch (error) {
        console.warn("method not made:", error);
        state.compare.failed.add(key);
      }
      drawCompare();
    }
  }
  preparing = false;
  if (state.compare.open && sentence !== state.now) prepareWays();
}

// ---- drawing ----

/** A wave that looks as the voice sounds: dense for high, tall for big. */
function wave({ pitch, size, rough, tremble }) {
  const turns = 3 * 2 ** (pitch / 9);
  const tall = 5.5 - size * 0.6;
  const points = [];
  for (let x = 0; x <= 72; x += 1.5) {
    const at = x / 72;
    const ragged = rough * [0, 3, -1, -3, 1.5][Math.round(x / 1.5) % 5] * Math.sin(Math.PI * at);
    const shaky = 1 - tremble * 0.6 * (0.5 + 0.5 * Math.cos(at * 25));
    points.push(`${x},${(11 + Math.sin(at * turns * 2 * Math.PI) * tall * shaky * Math.sin(Math.PI * at) + ragged).toFixed(1)}`);
  }
  return `<svg viewBox="0 0 72 22" aria-hidden="true"><polyline points="${points.join(" ")}"/></svg>`;
}

function choices(parent, list, onPick) {
  parent.replaceChildren(
    ...list.map(({ id, label }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.id = id;
      button.textContent = label;
      button.addEventListener("click", () => onPick(id));
      return button;
    }),
  );
}
const press = (parent, id) => {
  for (const b of parent.children) b.setAttribute("aria-pressed", String(b.dataset.id === id));
};

function draw() {
  const { view } = state;
  document.body.dataset.view = view;
  $("main").removeAttribute("aria-busy");
  $("start").hidden = view !== "start";
  $("recording").hidden = view !== "recording";
  $("tune").hidden = view !== "tune";
  $("play").hidden = view !== "tune";
  $("main").textContent = { start: "Record a sentence", recording: "Done", tune: "Hold to hear your own voice" }[view];
  if (view !== "tune") return;
  const voice = state.voices[state.who];
  press($("who"), state.who);
  const own = $("ready").querySelector('[data-id="own"]');
  own.disabled = !voice.own;
  own.querySelector("svg").outerHTML = wave(voice.own ?? READY[0]);
  press($("ready"), voice.id);
  for (const key of Object.keys(RANGES)) {
    // The Size slider runs from small to giant, against its number.
    $(key).value = key === "size" ? -voice.size : voice[key];
    $(`${key}-word`).textContent = words(key, voice[key]);
  }
  $("follows").setAttribute("aria-pressed", String(voice.follows));
  $("follows").textContent = voice.follows
    ? "Size follows Pitch: higher is smaller"
    : "Size is on its own. Tie it to Pitch again";
  $("trembles").hidden = voice.tremble === 0;
  $("back").hidden = !state.last;
  drawPlay();
  drawCompare();
}

function drawPlay() {
  $("play").classList.toggle("on", player.playing);
  $("play").setAttribute("aria-label", player.playing ? "Pause" : "Play");
}

function drawCompare() {
  const { voice, way, best, failed } = state.compare;
  const sentence = state.now;
  if (!sentence) return;
  press($("test-voice"), voice);
  press($("methods"), way);
  const keys = WAYS.map((w) => keyOf(w, testVoice()));
  [...$("methods").children].forEach((b, i) => {
    const isMade = sentence.made.has(keys[i]);
    b.setAttribute("aria-busy", String(state.compare.open && !isMade && !failed.has(keys[i])));
    b.disabled = failed.has(keys[i]);
    b.classList.toggle("best", best[voice] === WAYS[i]);
  });
  const isBest = best[voice] === way;
  $("best").setAttribute("aria-pressed", String(isBest));
  $("best").textContent = isBest
    ? `Number ${WAYS.indexOf(way) + 1} is your best ${testVoice().name.toLowerCase()}`
    : `Number ${WAYS.indexOf(way) + 1} sounds best`;
  const times = keys.map((key, i) => {
    if (failed.has(key)) return `${i + 1}: did not work here`;
    const answer = sentence.made.get(key);
    return `${i + 1}: ${answer ? `${answer.msPerS.toFixed(0)} ms` : "..."}`;
  });
  $("times").textContent =
    `Work for each second of speech on this phone:\n${times.join("   ")}\n` +
    `Once a recording, finding its pitch: ${sentence.pitchMsPerS.toFixed(0)} ms`;
}

let noteTimer = 0;
function note(text, { bad = false, act = null, stay = false } = {}) {
  clearTimeout(noteTimer);
  $("note").hidden = !text;
  $("note").classList.toggle("bad", bad);
  $("note").querySelector("span").textContent = text;
  const button = $("note").querySelector("button");
  button.hidden = !act;
  button.textContent = act?.label ?? "";
  button.onclick = act?.run ?? null;
  if (text && !stay && !bad) noteTimer = setTimeout(() => note(""), 7000);
}

// ---- a sentence comes in ----

function coming(on) {
  isComing = on;
  $("again").disabled = on;
}

/** Takes a sound into the loop. The sentence before stays one tap away. */
async function bring(soundIn) {
  const { samples, rate } = soundIn;
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const seconds = samples.length / rate;
  if (seconds < SHORTEST_S) throw new Error("That was too short. Say a whole sentence.");
  if (!(peak > HEARD)) throw new Error("Nothing was heard. Hold the phone closer and speak up.");
  const measured = await workshop.load(soundIn).catch((error) => {
    console.warn("not analysed:", error);
    throw new Error("The voice could not be read. Try once more.");
  });
  const sentence = {
    sound: soundIn,
    seconds,
    span: measured.span,
    pitchMsPerS: measured.ms / seconds,
    made: new Map(),
    levels: figure?.levelsOf(soundIn) ?? null,
  };
  sentence.plain = (await made(sentence, "none", startVoice())).buffer;
  const before = state.now;
  await enter(sentence);
  state.last = before;
  draw();
}

/** Back from the listening test to the character's own voice. */
function leaveCompare() {
  state.compare.open = false;
  $("compare").open = false;
}

/** Plays `sentence`; the voices tuned so far go with the characters. */
async function enter(sentence) {
  leaveCompare();
  state.now = sentence;
  state.compare.failed.clear();
  state.view = "tune";
  heard = { buffer: sentence.plain, voices: state.voices };
  player.begin(sentence.plain, sentence.span.from / sentence.sound.rate, sentence.span.to / sentence.sound.rate);
  draw();
  scrollTo(0, 0);
  await sound();
  if (!document.hidden) await player.play();
  draw();
}

function micTrouble(error) {
  if (error?.name === "NotAllowedError") return "The microphone is blocked. Allow it for this page in the browser, then try again.";
  if (error?.name === "NotFoundError") return "No microphone was found. You can use a file.";
  if (error?.name === "NotReadableError") return "Another app is using the microphone. Close it, then try again.";
  return "The microphone did not start. Try again, or use a file.";
}

const homeView = () => (state.now ? "tune" : "start");

async function startTake() {
  if (take || isComing) return;
  take = { opening: true };
  note("");
  player.pause();
  state.view = "start";
  draw();
  $("main").setAttribute("aria-busy", "true");
  $("main").textContent = "Opening the microphone";
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
    await context.resume();
    take = await record(context, endTake);
    state.view = "recording";
    // The page was left while the microphone opened: nobody is speaking.
    if (document.hidden) return void endTake();
  } catch (error) {
    take = null;
    state.view = homeView();
    note(micTrouble(error), { bad: true });
  }
  draw();
}

async function endTake() {
  if (!take?.stop) return;
  const ended = take;
  take = null;
  coming(true);
  $("main").setAttribute("aria-busy", "true");
  $("main").textContent = "Getting your voice ready";
  try {
    const got = await ended.stop().catch(() => {
      throw new Error("The recording could not be read. Try once more.");
    });
    await bring(got);
  } catch (error) {
    state.view = homeView();
    draw();
    note(error.message + (state.now ? " Your last sentence is still here." : ""), { bad: true });
  }
  coming(false);
}

$("file").querySelector("input").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file || take || isComing) return;
  note("");
  coming(true);
  $("main").disabled = true;
  $("busy").textContent = "Reading the file";
  try {
    const got = await decode(file).catch((error) => {
      if (error.cause === "size") throw error;
      throw new Error("The browser cannot read sound from this file. Try an mp3, m4a or wav.");
    });
    await bring(got);
    if (got.cut) note(`The file is longer: these are its first ${LONGEST_S} seconds.`);
  } catch (error) {
    note(error.message, { bad: true });
  }
  $("busy").textContent = "";
  $("main").disabled = false;
  coming(false);
});

// ---- controls ----

choices($("who"), Object.entries(CAST).map(([id, label]) => ({ id, label })), (id) => {
  state.who = id;
  leaveCompare();
  draw();
  sound();
});
const change = (voice) => {
  state.voices = { ...state.voices, [state.who]: voice };
  leaveCompare();
  draw();
  sound();
};
choices($("ready"), [...READY.map((r) => ({ id: r.id, label: r.name })), { id: "own", label: "Your own mix" }], (id) =>
  change(pick(state.voices[state.who], id)),
);
[...$("ready").children].forEach((b, i) => b.insertAdjacentHTML("afterbegin", wave(READY[i] ?? READY[0])));

for (const [key, set] of [
  ["pitch", setPitch],
  ["size", (voice, v) => setSize(voice, -v)],
  ["rough", setRough],
]) {
  const { min, max, step } = RANGES[key];
  Object.assign($(key), key === "size" ? { min: -max, max: -min, step } : { min, max, step });
  $(key).addEventListener("input", () => change(set(state.voices[state.who], Number($(key).value))));
}
$("follows").addEventListener("click", () => {
  const voice = state.voices[state.who];
  change(voice.follows ? setSize(voice, voice.size) : follow(voice));
});

$("play").addEventListener("click", async () => {
  if (player.playing) player.pause();
  else await player.play();
  drawPlay();
});

/** The big button: a tap records or ends, a hold gives the own voice. */
function holdOwn(on) {
  if (state.view !== "tune" || state.held === on || !state.now) return;
  state.held = on;
  $("main").classList.toggle("held", on);
  $("main").textContent = on ? "Your own voice" : "Hold to hear your own voice";
  player.use(on ? state.now.plain : heard.buffer);
  if (on && !player.playing) player.play().then(drawPlay);
}
$("main").addEventListener("click", () => {
  if (state.view === "start") startTake();
  else if (state.view === "recording") endTake();
});
$("main").addEventListener("pointerdown", (e) => {
  if (state.view !== "tune") return;
  $("main").setPointerCapture(e.pointerId);
  holdOwn(true);
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
  $("main").addEventListener(type, () => holdOwn(false));
}
$("main").addEventListener("contextmenu", (e) => e.preventDefault());
$("main").addEventListener("keydown", (e) => (e.key === " " || e.key === "Enter") && holdOwn(true));
$("main").addEventListener("keyup", () => holdOwn(false));

$("again").addEventListener("click", startTake);
$("back").addEventListener("click", async () => {
  const { last, now } = state;
  state.last = now;
  await enter(last);
  note("This is the sentence before.");
});

choices($("test-voice"), Object.entries(TEST_VOICES).map(([id, v]) => ({ id, label: v.name })), (id) => {
  state.compare.voice = id;
  drawCompare();
  sound();
});
choices($("methods"), WAYS.map((id, i) => ({ id, label: String(i + 1) })), (id) => {
  state.compare.way = id;
  drawCompare();
  sound();
});
$("names").replaceChildren(
  ...WAYS.map((way) => Object.assign(document.createElement("li"), { textContent: METHODS[way] })),
);
$("compare").addEventListener("toggle", (e) => {
  if (e.target !== $("compare")) return;
  state.compare.open = $("compare").open;
  drawCompare();
  sound();
});
$("best").addEventListener("click", () => {
  const { best, voice, way } = state.compare;
  if (best[voice] === way) delete best[voice];
  else best[voice] = way;
  drawCompare();
});

function result() {
  const { best } = state.compare;
  const { made: all, seconds, pitchMsPerS } = state.now;
  const lines = ["Theater voices, listening test"];
  for (const [id, voice] of Object.entries(TEST_VOICES)) {
    const times = WAYS.map((way, i) => {
      const answer = all.get(keyOf(way, voice));
      return `${i + 1} ${way} ${answer ? `${answer.msPerS.toFixed(1)} ms/s` : "not made"}`;
    });
    lines.push(`${voice.name} (pitch ${voice.pitch}, size ${voice.size}): ${times.join(", ")}; best: ${best[id] ?? "not chosen"}`);
  }
  lines.push(`Pitch search, once a recording: ${pitchMsPerS.toFixed(1)} ms/s; sentence ${seconds.toFixed(1)} s`);
  for (const [id, name] of Object.entries(CAST)) {
    const { id: from, pitch, size, rough, tremble } = state.voices[id];
    lines.push(`${name}: ${from}, pitch ${pitch}, size ${size}, rough ${rough}, tremble ${tremble}`);
  }
  lines.push(navigator.userAgent);
  return lines.join("\n");
}
$("copy").addEventListener("click", async () => {
  const text = result();
  $("result").value = text;
  try {
    await navigator.clipboard.writeText(text);
    $("copy").textContent = "Copied. Copy again";
    $("result").hidden = true;
  } catch {
    // Without the right to copy, the text is there to be taken by hand.
    $("copy").textContent = "Copy it from here";
    $("result").hidden = false;
    $("result").select();
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  player.pause();
  drawPlay();
  if (take?.stop) endTake();
});
addEventListener("beforeunload", (e) => state.now && e.preventDefault());

// ---- the figure, once its pictures are there ----

let figure = null;
import("./figure.js")
  .then((module) => {
    const shown = module.mountFigure($("figure"));
    figure = { levelsOf: module.levelsOf, show: shown.show };
    if (state.now) state.now.levels = figure.levelsOf(state.now.sound);
  })
  .catch((error) => {
    // Without them the voices work all the same.
    console.warn("no figures:", error);
    $("figure").hidden = true;
    $("stand-in").hidden = false;
  });

let drawn = 0;
let before = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  if (take?.stop) {
    $("clock").textContent = String(Math.floor(take.seconds));
    $("level").firstElementChild.style.transform = `scaleX(${take.level().toFixed(3)})`;
    if (take.seconds >= LONGEST_S) endTake();
  }
  const tuning = state.view === "tune";
  $("stand-in").textContent = tuning ? CAST[state.who] : "";
  if (tuning) $("round").firstElementChild.style.transform = `scaleX(${player.round.toFixed(4)})`;
  // Every other frame is enough for a paper figure, and leaves the phone
  // more room for the voices.
  drawn += dt;
  if (drawn < 0.028) return;
  figure?.show(
    tuning ? state.who : null,
    tuning && player.playing ? state.now.levels : null,
    tuning ? player.place : now / 1000,
    drawn,
  );
  drawn = 0;
}
requestAnimationFrame(frame);
draw();
