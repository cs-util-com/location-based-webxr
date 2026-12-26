// After acting: how long each line took, the scene to watch with its text,
// the two edges of a line to drag, and what the microphone heard of the other
// figure's voice.
import { echoOf } from "./echo.js";
import { EAR, FRAME_S } from "./ear.js";
import { bordersOf, moveBorder, planOf } from "./playback.js";
import { lightWords, wordNodes } from "./prompter-view.js";
import { knowsRate, rateIn } from "./run.js";
import { measureEcho, now, playPlan } from "./sound.js";
import { $, PLACE_WORDS, WAY_WORDS, capital, colourFor, counted, make, nameOf, pictureOf, seconds } from "./words.js";

const BY_WORDS = { voice: "went on by itself", tap: "you tapped", time: "its time was over" };
/** The sound shown to each side of the line, seconds. */
const AROUND_S = 1.2;
/** What an arrow key moves an edge by, seconds. */
const STEP_S = 0.05;

/** The one result on the page. */
let r = null;

export function showResult(result) {
  stop();
  const recordedS = result.recording ? result.recording.levels.length * FRAME_S : 0;
  const startS = result.recording?.startS ?? 0;
  // From here on every time counts from the start of the recording.
  const take = result.run.attempts.map((a) => ({ ...a, fromS: a.fromS - startS, toS: a.toS - startS }));
  r = { ...result, take, recordedS, echoes: [], picked: null, playing: null };
  const { echoDb, roomDb, ownDb } = result.levels;
  const live = echoOf({ echoDb, roomDb, ownDb });
  if (live) r.echoes.push({ when: "While you acted", isOn: result.micSettings?.echoCancellation ?? null, echoDb, roomDb, ...live });
  r.picked = take.find((a) => a.role === "own")?.index ?? null;
  $("#result h1").textContent = `Your ${nameOf(result.run.who)} is done`;
  drawAll();
}

const own = () => r.take.filter((a) => a.role === "own");
const plan = () => planOf(r.take, r.run.lines);
const lineOf = (index) => r.run.lines[index];

function drawAll() {
  const { blocks, lengthS } = plan();
  const rate = knowsRate(r.run)
    ? `You speak about ${rateIn(r.run).toFixed(1)} syllables a second.`
    : "Too few lines were heard to know your own pace.";
  const memory = r.recording ? "The recording is only in this page's memory." : "There is no recording, since there was no microphone.";
  $("#sum").textContent = `${capital(counted(own().length, "line"))} of yours, a scene of ${Math.round(lengthS)} s. ${rate} ${memory}`;
  drawFilm(blocks[0], 0);
  drawLines();
  drawCut();
  drawEcho();
  drawPlay();
  $("#copied").hidden = true;
}

// ---- the lines ----

function drawLines() {
  $("#lines").replaceChildren(
    ...r.take.map((a) => {
      const { text, who } = lineOf(a.index);
      const isOwn = a.role === "own";
      const words = make("span", { textContent: `${isOwn ? "" : `${nameOf(who)}: `}${text.replace(/\s*\(pause[^)]*\)/g, " ...")}` });
      const time = make("time", { textContent: seconds(a.toS - a.fromS) });
      const wait = a.by === "voice" ? `, ${seconds(a.waitS)} after your last word` : "";
      const how = isOwn ? make("small", { textContent: `${WAY_WORDS[a.way].name}: ${BY_WORDS[a.by]}${wait}` }) : null;
      const row = make(isOwn ? "button" : "div", { className: isOwn ? "own" : "other" }, make("i"), words, time, how);
      colourFor(row, who);
      if (isOwn) {
        row.type = "button";
        row.setAttribute("aria-current", String(a.index === r.picked));
        row.addEventListener("click", () => pick(a.index));
      }
      return make("li", {}, row);
    }),
  );
}

/** Takes a line in hand: its edges are shown and it is played. */
function pick(index) {
  r.picked = index;
  drawLines();
  drawCut();
  const block = plan().blocks.find((b) => b.index === index);
  play(block.atS, block.atS + block.lengthS);
}

// ---- playing ----

function drawPlay() {
  $("#play").textContent = r.playing ? "Stop" : "Play the scene";
}

/** Ends the sound of the scene. */
export function stop() {
  if (!r?.playing) return;
  cancelAnimationFrame(r.playing.frame);
  r.playing.sound.stop();
  r.playing = null;
  drawPlay();
}

function play(fromS = 0, untilS = Infinity) {
  stop();
  const { blocks, lengthS } = plan();
  const wanted = untilS === Infinity ? blocks : blocks.filter((b) => b.atS >= fromS && b.atS + b.lengthS <= untilS + 0.01);
  const sound = playPlan({ blocks: wanted, recording: r.recording, voices: r.voices, fromS });
  const end = Math.min(untilS, lengthS);
  const step = () => {
    const t = now() - sound.startS;
    if (t >= end) return stop();
    drawFilm(blocks.findLast((b) => b.atS <= Math.max(fromS, t)), t);
    r.playing.frame = requestAnimationFrame(step);
  };
  r.playing = { sound, frame: requestAnimationFrame(step) };
  drawPlay();
}

let filmed = null;
function drawFilm(block, t) {
  if (!block) return;
  const { text, who } = lineOf(block.index);
  const film = $("#film");
  if (filmed !== `${who} ${block.index}`) {
    filmed = `${who} ${block.index}`;
    film.dataset.role = block.role;
    colourFor(film, who);
    film.querySelector("img").hidden = who === "player";
    if (who !== "player") film.querySelector("img").src = pictureOf(who);
    film.querySelector("b").textContent = who === r.run.who ? `You, the ${nameOf(who)}` : nameOf(who);
    film.querySelector(".words").replaceChildren(...wordNodes(text));
  }
  lightWords(film.querySelector(".words"), text, Math.max(0, (t - block.atS) / block.lengthS));
  film.querySelector(".time i").style.transform = `scaleX(${Math.min(1, Math.max(0, t / plan().lengthS)).toFixed(3)})`;
}

$("#play").addEventListener("click", () => (r.playing ? stop() : play()));

// ---- the edges of a line ----

/** The stretch of the recording that is shown around the picked line. It
 *  stays while a finger drags, or the edge would run away from it. */
let shown = null;

function drawCut() {
  const line = r.take.find((a) => a.index === r.picked);
  $("#cut").hidden = !line || !r.recording;
  if ($("#cut").hidden) return;
  shown = { fromS: Math.max(0, line.fromS - AROUND_S), toS: Math.min(r.recordedS, line.toS + AROUND_S) };
  $("#cut").setAttribute("aria-label", `Where "${lineOf(line.index).text}" begins and ends`);
  drawWave(line);
}

function drawWave(line) {
  const canvas = $("#cut canvas");
  const { clientWidth: w, clientHeight: h } = canvas.parentElement;
  const dense = Math.min(3, devicePixelRatio);
  canvas.width = w * dense;
  canvas.height = h * dense;
  const c = canvas.getContext("2d");
  c.scale(dense, dense);
  const span = shown.toS - shown.fromS;
  const { levels } = r.recording;
  const loud = Math.max(-40, ...levels.slice(Math.floor(shown.fromS / FRAME_S), Math.ceil(shown.toS / FRAME_S)));
  for (let x = 0; x < w; x += 4) {
    const t = shown.fromS + (x / w) * span;
    const i = Math.floor(t / FRAME_S);
    const db = Math.max(-90, ...levels.slice(i, i + Math.max(1, Math.round(((4 / w) * span) / FRAME_S))));
    const tall = Math.max(2, Math.min(1, Math.max(0, 1 + (db - loud) / 40)) * (h - 16));
    c.fillStyle = t >= line.fromS && t <= line.toS ? "#fff" : "#5d6479";
    c.fillRect(x, (h - tall) / 2, 2.5, tall);
  }
  for (const edge of document.querySelectorAll(".edge")) {
    const t = line[edge.dataset.edge];
    const { least, most } = bordersOf(r.take, line.index, r.recordedS);
    edge.style.left = `${((t - shown.fromS) / span) * 100}%`;
    edge.setAttribute("aria-valuemin", least.toFixed(2));
    edge.setAttribute("aria-valuemax", most.toFixed(2));
    edge.setAttribute("aria-valuenow", t.toFixed(2));
    edge.setAttribute("aria-valuetext", `${t.toFixed(2)} seconds into the recording`);
  }
}

function moveEdge(edge, toS) {
  const held = Math.min(shown.toS, Math.max(shown.fromS, toS));
  r.take = moveBorder(r.take, r.picked, edge, held, r.recordedS);
  drawWave(r.take.find((a) => a.index === r.picked));
}

for (const edge of document.querySelectorAll(".edge")) {
  const { edge: which } = edge.dataset;
  edge.addEventListener("pointerdown", (e) => {
    stop();
    edge.setPointerCapture(e.pointerId);
  });
  edge.addEventListener("pointermove", (e) => {
    if (!edge.hasPointerCapture(e.pointerId)) return;
    const { left, width } = edge.parentElement.getBoundingClientRect();
    moveEdge(which, shown.fromS + ((e.clientX - left) / width) * (shown.toS - shown.fromS));
  });
  // Let go, it is heard at once: that is how one knows it is right.
  edge.addEventListener("lostpointercapture", () => pick(r.picked));
  edge.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -STEP_S, ArrowRight: STEP_S }[e.key];
    if (!step) return;
    e.preventDefault();
    moveEdge(which, r.take.find((a) => a.index === r.picked)[which] + step);
    drawLines();
  });
}
addEventListener("resize", () => r && !$("#cut").hidden && document.body.dataset.screen === "result" && drawCut());

// ---- the other figure's voice in the microphone ----

const ECHO_WORDS = {
  none: (who) => `The ${who}'s voice does not come back: your recording holds only you.`,
  faint: (who) => `The ${who}'s voice comes back faintly, far below yours. It will hardly be noticed.`,
  clear: (who) => `The ${who}'s voice comes back clearly: it would be heard twice in the scene.`,
};
const ECHO_SHORT = { none: "does not come back", faint: "comes back faintly", clear: "comes back clearly" };
const stateOf = (isOn) => (isOn === null ? "echo cancellation unknown" : `echo cancellation ${isOn ? "on" : "off"}`);

function echoNumbers({ echoDb, roomDb, overRoomDb, belowOwnDb }) {
  const below = belowOwnDb === null ? "" : belowOwnDb >= 0 ? `, ${belowOwnDb} dB below your voice` : `, ${-belowOwnDb} dB above your voice`;
  return `${Math.round(echoDb)} dB, ${overRoomDb} dB above the room (${Math.round(roomDb)} dB)${below}`;
}

function drawEcho() {
  const who = nameOf(r.partner);
  $("#echo-title").textContent = `The ${who}'s voice in your microphone`;
  const nothing = r.recording ? "Not measured: no voice came from the speaker." : "Not measured: there was no microphone.";
  $("#echo-found").replaceChildren(
    ...(r.echoes.length > 0
      ? [
          make("p", { textContent: ECHO_WORDS[r.echoes[0].verdict](who) }),
          ...r.echoes.map((e) => make("small", { textContent: `${e.when}, ${stateOf(e.isOn)}: ${ECHO_SHORT[e.verdict]}, ${echoNumbers(e)}` })),
        ]
      : [make("p", { textContent: nothing })]),
  );
  $("#measure").hidden = !r.recording || Object.keys(r.voices).length === 0;
  $("#measure").textContent = "Compare it on and off";
}

$("#measure").addEventListener("click", async () => {
  const button = $("#measure");
  if (button.ariaBusy === "true") return;
  stop();
  button.ariaBusy = "true";
  const mine = r;
  try {
    const found = [];
    for (const isOn of [true, false]) {
      button.textContent = `Stay quiet ... ${isOn ? "1" : "2"} of 2`;
      const { isSet, ...levels } = await measureEcho(Object.values(mine.voices)[0], isOn);
      const echo = echoOf({ ...levels, ownDb: mine.levels.ownDb });
      if (echo) found.push({ when: "In a quiet test", isOn: isSet, ...levels, ...echo });
    }
    mine.echoes = [...mine.echoes.filter((e) => e.when === "While you acted"), ...found];
    button.ariaBusy = "false";
    drawEcho();
  } catch (error) {
    button.ariaBusy = "false";
    drawEcho();
    $("#echo-found").append(make("p", { className: "trouble", textContent: error.message }));
  }
});

// ---- copying ----

const settingsLine = () => {
  const { micSettings: m, chosen } = r;
  const flag = (v) => (v === undefined ? "?" : v ? "on" : "off");
  const mic = m ? `echo cancellation ${flag(m.echoCancellation)}, noise suppression ${flag(m.noiseSuppression)}, auto gain ${flag(m.autoGainControl)}, ${m.sampleRate ?? "?"} Hz` : "none";
  return [`Room: ${chosen.room}; text: ${PLACE_WORDS[chosen.place].name}`, `Microphone: ${mic}`];
};

function resultText() {
  const count = (test) => own().filter(test).length;
  const ways = Object.keys(WAY_WORDS).filter((way) => count((a) => a.way === way) > 0);
  return [
    `Theater prompter: the ${nameOf(r.run.who)}`,
    ...settingsLine(),
    `Ear: quiet ${EAR.quietS} to ${EAR.longQuietS} s, ${EAR.marginDb} dB over the room`,
    `Pace: ${rateIn(r.run).toFixed(2)} a second${knowsRate(r.run) ? " (own)" : " (not learned)"}; went back ${r.run.backs} times`,
    ...ways.map((way) => {
      const mine = own().filter((a) => a.way === way);
      return `${WAY_WORDS[way].name}: ${mine.length} lines, ${count((a) => a.way === way && a.by === "tap")} by tap`;
    }),
    ...r.take.map((a) => {
      const wait = a.waitS === null ? "" : `, waited ${a.waitS.toFixed(2)} s`;
      return `  ${a.index + 1} ${nameOf(lineOf(a.index).who)} ${(a.toS - a.fromS).toFixed(2)} s${a.role === "own" ? ` (${WAY_WORDS[a.way].name}, ${a.by}${wait})` : ""}`;
    }),
    ...r.echoes.map((e) => `Echo, ${e.when.toLowerCase()}, ${stateOf(e.isOn)}: ${e.verdict}, ${echoNumbers(e)}`),
    navigator.userAgent,
  ].join("\n");
}

$("#copy").addEventListener("click", async () => {
  const text = resultText();
  try {
    await navigator.clipboard.writeText(text);
    $("#copy").textContent = "Copied";
    setTimeout(() => ($("#copy").textContent = "Copy result"), 2000);
  } catch {
    // Where the page may not write to the clipboard, the person can.
    $("#copied").hidden = false;
    $("#copied").value = text;
    $("#copied").select();
  }
});
