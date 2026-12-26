// The page: a play whose pauses are wrong, and a finger that pulls them.
import { createBackGuard } from "../theater-flow-shared/back-guard.js";
import { createHistory } from "../theater-pins-a-timeline/history.js";
import { makeTakes, TRUTH } from "./made-take.js";
import { movedAt } from "./movement.js";
import { createOwnVoice } from "./own-voice.js";
import { GRIP_S, gapAt, pauseBefore, pull, quietBefore, recordedAt, sceneLength, tidy } from "./pauses.js";
import { CAST, LINES, WHOS } from "./play-text.js";
import { createPlayer } from "./player.js";
import { renderLane } from "./sound.js";
import { FINDING, findSpeech, loudness } from "./speech.js";
import { createTimeline, el, seconds } from "./timeline.js";

const $ = (id) => document.getElementById(id);
/** So much is heard before and after a gap that was pulled, seconds. */
const BEFORE_S = 1.2;
const AFTER_S = 1.6;
/** Of a long gap only its end is heard. */
const MOST_GAP_S = 2.5;
/** `?order=keep` tries the rule that NOTES.md proposes. */
const KEEPS_ORDER = new URLSearchParams(location.search).get("order") === "keep";
const LEVEL_STEPS = 4;
/** What a figure says stays below the button at the top, px. */
const MINE_PX = 56;
/** So many letters fit over a figure in two lines. */
const MOST_LETTERS = 34;

/** A recording with everything that is worked out from it once. */
function makeDoc({ whos, takes, hears, textOf, plannedOf, movedAt: moves }) {
  const found = takes.map((take, i) => findSpeech(take, FINDING, hears(i).map((k) => takes[k])));
  const levels = takes.map((take, i) => Array.from(loudness(take), (v) => Math.min(1, v / found[i].loud)));
  const texts = found.map(({ speeches }, l) => speeches.map((speech, i) => textOf(l, speech, i)));
  const lanes = found.map(({ speeches }, i) => ({
    lengthS: takes[i].samples.length / takes[i].rate,
    speeches: speeches.map(({ from, to }) => ({ at: Math.round(1000 * from) / 1000, len: Math.round(1000 * (to - from)) / 1000, from })),
  }));
  return {
    whos: whos.map((who) => ({ who, name: CAST[who].name })),
    takes,
    leaks: found.map(({ leaks }) => leaks),
    levels,
    lanes,
    words: texts.map((row) => row.map(({ words }) => words)),
    planned: (l, i) => plannedOf(texts[l][i], texts[l][i - 1]),
    waves: found.map(({ speeches }, l) =>
      speeches.map(({ from, to }) => {
        const part = levels[l].slice(Math.round(from * 100), Math.round(to * 100));
        const steps = [];
        for (let i = 0; i < part.length; i += LEVEL_STEPS) steps.push(Math.max(...part.slice(i, i + LEVEL_STEPS)));
        return steps.length > 1 ? steps : [0, 0];
      }),
    ),
    moves,
    history: createHistory({ lanes, byHand: [] }),
    rendered: [],
  };
}

/** The words of a block are those that were said in its middle. */
function madeText(l, { from, to }) {
  const parts = TRUTH.filter((part) => part.who === WHOS[l] && (part.from + part.to) / 2 > from && (part.from + part.to) / 2 < to);
  return { words: parts.map(({ text }) => text).join(" "), line: parts[0]?.line };
}

const player = createPlayer();
let doc = null;
let madeDoc = null;
/** The two own takes with their pulls; new ones take their place. */
let ownDoc = null;
let t = 0;
let isOnly = false;
/** `{ lane, index, base, result }` while a grip is held. */
let held = null;
/** What "Tidy up" would do, until it is kept or left. */
let offer = null;
/** The gap that was pulled last. */
let focus = null;
let isPlaying = false;
/** Where the play head goes back to after the sound around a gap. */
let backTo = null;
/** It played when a finger went onto the map, and goes on when it leaves. */
let resumes = false;
let stage = null;

const lanesNow = () => held?.result.lanes ?? offer?.lanes ?? doc.history.now.lanes;
const key = (l, i) => `${l}:${i}`;

// ---- words ----

function say(words, number = "") {
  $("number").textContent = number;
  if (typeof words === "string") $("words").textContent = words;
  else $("words").replaceChildren(...words);
}
const hello = () =>
  say(["Too slow here, two at once there. Pull a grip ", el("i", "grip-sign"), " to move what comes after it."]);

/** The gap in words: how long it is, and what it is to the one before. */
function sayGap(lanes, { lane, index }, stopped = null, passes = false) {
  const name = (l) => doc.whos[l].name;
  const heard = seconds(quietBefore(lanes[lane], index));
  const { pauseS: plannedS } = doc.planned(lane, index);
  const pause = pauseBefore(lanes, lane, index, (l, i) => Boolean(doc.planned(l, i).aside));
  let words = pause ? `quiet from the ${name(lane)}.` : `quiet, then the ${name(lane)} begins the play.`;
  if (pause && pause.after !== lane) {
    words = pause.pauseS < 0 ? `quiet from the ${name(lane)}, who begins ${seconds(-pause.pauseS)} before the ${name(pause.after)} is done.` : `quiet from the ${name(lane)}, who begins ${seconds(pause.pauseS)} after the ${name(pause.after)}.`;
  }
  if (stopped !== null && passes) words = `No shorter: the ${name(lane)} would begin before the ${name(stopped)}, who spoke first.`;
  else if (stopped === lane) words = `No shorter: the ${name(lane)} would talk without a breath.`;
  else if (stopped !== null) words = `No shorter: here the ${name(stopped)} has no quiet left to give.`;
  else if (plannedS) words += ` The text plans ${seconds(plannedS)}.`;
  say(words, heard);
}

// ---- sound ----

/** The lanes as sound; only what has changed is made again. */
function rendered(lanes) {
  const totalS = sceneLength(lanes);
  return lanes.map((lane, i) => {
    const name = `${totalS}|${lane.speeches.map(({ at }) => at).join()}`;
    const last = doc.rendered[i];
    if (last?.name !== name) doc.rendered[i] = { name, samples: renderLane(doc.takes[i], lane, doc.leaks[i], totalS), rate: doc.takes[i].rate };
    return doc.rendered[i];
  });
}
function play(from, to = null) {
  const lanes = lanesNow();
  const end = sceneLength(lanes);
  backTo = to === null ? null : from;
  t = from;
  isPlaying = true;
  timeline.follow();
  player.play(rendered(lanes), from, Math.min(end, to ?? end));
  render();
}
function pause() {
  isPlaying = false;
  player.stop();
  render();
}
function hearGap({ lane, index }) {
  const { at, to } = gapAt(lanesNow()[lane], index);
  play(Math.max(0, at - BEFORE_S, to - MOST_GAP_S - BEFORE_S), to + AFTER_S);
}

// ---- what a finger does ----

const timeline = createTimeline($("timeline"), {
  /** `isHeld`: the finger is still on its way, and `arrive` comes. */
  seek(to, isHeld = false) {
    resumes ||= isPlaying && backTo === null;
    if (isPlaying) pause();
    t = Math.min(sceneLength(lanesNow()), Math.max(0, to));
    if (!isHeld) this.arrive();
  },
  arrive() {
    if (resumes) play(t);
    resumes = false;
  },
  grab(lane, index) {
    if (isPlaying) pause();
    focus = { lane, index };
    const base = doc.history.now;
    held = { lane, index, base, result: pull(base.lanes, { lane, index, by: 0 }, { only: isOnly }) };
    timeline.render(model());
    sayGap(base.lanes, focus);
  },
  pull(by) {
    const { lane, index, base, result } = held;
    const last = result.stoppedBy;
    held.result = pull(base.lanes, { lane, index, by }, { only: isOnly, keepsOrder: KEEPS_ORDER });
    const { lanes, stoppedBy } = held.result;
    t = lanes[lane].speeches[index].at;
    if (stoppedBy !== null && last === null) navigator.vibrate?.(12);
    timeline.render(model());
    sayGap(lanes, held, stoppedBy, held.result.passes);
  },
  drop() {
    const { lane, index, result } = held;
    held = null;
    if (result.by !== 0) change(result.lanes, { lane, index });
    sayGap(lanesNow(), { lane, index });
    hearGap({ lane, index });
  },
  letBe() {
    held = null;
    render();
  },
  nudge(lane, index, by) {
    if (isPlaying) pause();
    focus = { lane, index };
    const { lanes, by: done, stoppedBy, passes } = pull(doc.history.now.lanes, { lane, index, by }, { only: isOnly, keepsOrder: KEEPS_ORDER });
    if (done !== 0) change(lanes, focus);
    t = lanesNow()[lane].speeches[index].at;
    render();
    timeline.lookAt(t);
    sayGap(lanesNow(), focus, stoppedBy, passes);
  },
});

/** One step that can be undone. */
function change(lanes, byHand = null) {
  const now = doc.history.now;
  const hand = byHand ? [...new Set([...now.byHand, key(byHand.lane, byHand.index)])] : now.byHand;
  doc.history.change({ lanes, byHand: hand }, byHand ? { ...byHand, words: "the pull" } : { words: "“Tidy up”" });
  render();
}

/** Lets the blocks slide to where they belong now, instead of jumping. */
function slide(run) {
  $("timeline").classList.add("slides");
  run();
  setTimeout(() => $("timeline").classList.remove("slides"), 500);
}

function step(way) {
  if (isPlaying) pause();
  const label = doc.history[way]();
  if (!label) return;
  slide(render);
  focus = "lane" in label ? { lane: label.lane, index: label.index } : null;
  t = Math.min(t, sceneLength(lanesNow()));
  if (focus) timeline.lookAt(gapAt(lanesNow()[focus.lane], focus.index).to);
  render();
  say(`${way === "undo" ? "Taken back" : "Done again"}: ${label.words}${focus ? ` before “${doc.words[focus.lane][focus.index]}”` : ""}.`);
}
$("undo").addEventListener("click", () => step("undo"));
$("redo").addEventListener("click", () => step("redo"));

for (const [id, only] of [["all", false], ["only", true]]) {
  $(id).addEventListener("click", () => {
    isOnly = only;
    render();
    say(only ? "A pull now moves one character. The others stay where they are." : "A pull now moves everyone who speaks later, so that answers stay answers.");
  });
}

$("play").addEventListener("click", () => {
  if (isPlaying) return pause();
  play(t > sceneLength(lanesNow()) - 0.2 ? 0 : t);
});

$("tidy").addEventListener("click", () => {
  if (isPlaying) pause();
  const { lanes, byHand } = doc.history.now;
  const hand = new Set(byHand);
  const { lanes: after, changes } = tidy(lanes, doc.planned, (l, i) => hand.has(key(l, i)), { keepsOrder: KEEPS_ORDER });
  if (!changes.length) return say("Nothing to tidy up: every pause fits already, or you pulled it yourself.");
  offer = { lanes: after, changes };
  focus = null;
  const saved = sceneLength(lanes) - sceneLength(after);
  slide(render);
  t = Math.max(0, after[changes[0].lane].speeches[changes[0].index].at - 2);
  timeline.lookAt(t, 0.1);
  render();
  const many = changes.length === 1 ? "1 pause changes" : `${changes.length} pauses change`;
  say(`${many}, the play gets ${seconds(Math.abs(saved))} ${saved >= 0 ? "shorter" : "longer"}. Play it, then keep it or leave it.`);
});
function decide(isKept) {
  if (isPlaying) pause();
  const { lanes, changes } = offer;
  offer = null;
  if (isKept) change(lanes);
  slide(render);
  t = Math.min(t, sceneLength(lanesNow()));
  render();
  say(isKept ? `Kept: ${changes.length === 1 ? "1 pause" : `${changes.length} pauses`} changed. Undo brings them back.` : "Left as it was.");
}
$("keep").addEventListener("click", () => decide(true));
$("leave").addEventListener("click", () => decide(false));

// ---- one's own voice ----

const ownVoice = createOwnVoice(player, (takes) => {
  ownDoc = makeDoc({
    whos: ["king", "jester"],
    takes,
    hears: (i) => (i === 1 ? [0] : []),
    textOf: (l, speech, i) => ({ words: `${i + 1}` }),
    plannedOf: () => ({}),
    // Nobody walked: they stand and turn a little, as somebody who listens.
    movedAt: (who, s) => ({ ...movedAt(who, 0), yaw: (who === "king" ? 0.35 : -0.35) + 0.12 * Math.sin(s * 0.9), pitch: 0.04 * Math.sin(s * 1.7) }),
  });
  openDoc(ownDoc);
  const grips = doc.lanes.reduce((sum, lane) => sum + lane.speeches.filter((_, i) => gapAt(lane, i).to - gapAt(lane, i).at > GRIP_S).length, 0);
  say(grips ? "Your two voices, only in this page's memory. Pull the gaps until they talk to each other." : "No gap is long enough to pull. Record again, and leave more quiet between sentences.");
});
$("mine").addEventListener("click", () => {
  if (isPlaying) pause();
  if (!ownDoc) return ownVoice.open();
  openDoc(doc === madeDoc ? ownDoc : madeDoc);
  if (doc === madeDoc) hello();
  else say("Your two voices again, as you left them.");
});
$("mine-again").addEventListener("click", () => {
  if (isPlaying) pause();
  ownVoice.open();
});
const guardBack = createBackGuard(() => {
  if (ownDoc) say("Go back once more to leave. Your two voices are gone then.");
  else history.back();
  return false;
});
addEventListener("click", () => ownDoc && guardBack());
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (isPlaying) pause();
  ownVoice.hide();
});

// ---- the picture ----

function model() {
  return {
    lanes: lanesNow(),
    moved: held?.result.moved ?? null,
    stoppedBy: held?.result.stoppedBy ?? null,
    passes: held?.result.passes ?? false,
    focus,
    changes: offer?.changes,
    isLocked: Boolean(offer),
  };
}
function render() {
  if (!doc) return;
  timeline.render(model());
  const { history } = doc;
  $("undo").disabled = !history.undoable;
  $("redo").disabled = !history.redoable;
  for (const id of ["undo", "redo", "tidy"]) $(id).hidden = Boolean(offer);
  for (const id of ["keep", "leave"]) $(id).hidden = !offer;
  $("deck").classList.toggle("asks", Boolean(offer));
  $("moves").classList.toggle("off", Boolean(offer));
  $("all").setAttribute("aria-pressed", String(!isOnly));
  $("only").setAttribute("aria-pressed", String(isOnly));
  $("play").classList.toggle("plays", isPlaying);
  $("play").setAttribute("aria-label", isPlaying ? "Pause" : "Play");
  $("mine").textContent = doc !== madeDoc ? "Back to the play" : ownDoc ? "Back to my voices" : "Try it with my voice";
  $("mine-again").hidden = doc === madeDoc;
}
function openDoc(next) {
  doc = next;
  [held, offer, focus, t] = [null, null, null, 0];
  timeline.open(doc);
  render();
}

const bubbles = WHOS.map((_, i) => {
  const bubble = el("div", "bubble");
  bubble.style.setProperty("--colour", `var(--lane-${i + 1})`);
  bubble.hidden = true;
  $("bubbles").append(bubble);
  return bubble;
});
/** What a figure is seen doing at `t`: its recording, and a breath. */
function figureAt(i) {
  const { rec, still } = recordedAt(lanesNow()[i], t);
  const at = doc.moves(doc.whos[i].who, rec);
  const breath = 0.012 * Math.sin((2 * Math.PI * t) / 4 + i);
  // One that comes to rest in a hop comes down first.
  return { ...at, rise: at.rise * (1 - still), pitch: at.pitch + breath * (0.4 + still), rec };
}
/** What is said about now: of a long speech one or two short lines. */
function partOf(words, progress) {
  const parts = [""];
  const many = Math.ceil(words.length / MOST_LETTERS);
  for (const word of words.split(" ")) {
    const last = parts.at(-1);
    if (last.length >= words.length / many - 3) parts.push(word);
    else parts[parts.length - 1] = last ? `${last} ${word}` : word;
  }
  let letters = progress * parts.join("").length;
  return parts.find((part) => (letters -= part.length) < 0) ?? parts.at(-1);
}
function drawStage(dt) {
  WHOS.forEach((_, i) => {
    const bubble = bubbles[i];
    if (!doc.whos[i]) {
      stage.show(i, null);
      bubble.hidden = true;
      return;
    }
    const at = figureAt(i);
    const { speeches } = lanesNow()[i];
    const says = speeches.findIndex((s) => t >= s.at && t < s.at + s.len);
    const level = says < 0 || !(isPlaying || held) ? 0 : (doc.levels[i][Math.floor(at.rec * 100)] ?? 0);
    stage.show(i, at, level, dt);
    const words = says < 0 || doc !== madeDoc ? "" : partOf(doc.words[i][says], (t - speeches[says].at) / speeches[says].len);
    bubble.hidden = !words;
    if (!words) return;
    if (bubble.textContent !== words) bubble.textContent = words;
    const { x, y } = stage.topOf(i, at);
    const [w, h] = [bubble.offsetWidth / 2 + 6, bubble.offsetHeight];
    const left = Math.min($("stage").clientWidth - w, Math.max(w, x));
    bubble.style.translate = `calc(${left.toFixed(1)}px - 50%) ${Math.max(Math.min(MINE_PX, $("stage").clientHeight / 5), y - h - 4).toFixed(1)}px`;
  });
  stage.draw();
}

let last = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (doc) {
    if (isPlaying) {
      t = player.headS() ?? t;
      if (t >= player.endS() - 0.01) {
        pause();
        if (backTo !== null) t = backTo;
      }
    }
    timeline.frame(t, isPlaying, dt);
    if (stage) drawStage(dt);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// The timeline does not wait for the picture, nor need it.
const colours = [1, 2, 3].map((n) => getComputedStyle(document.documentElement).getPropertyValue(`--lane-${n}`).trim());
import("./stage.js")
  .then(({ mountStage }) => (stage = mountStage($("stage"), WHOS, colours)))
  .catch(() => ($("no-stage").hidden = false));

async function openPlay() {
  const answer = await fetch("voices.bin");
  if (!answer.ok) throw new Error(`voices.bin: ${answer.status}`);
  const takes = makeTakes(new Uint8Array(await answer.arrayBuffer()));
  madeDoc = makeDoc({
    whos: WHOS,
    takes: WHOS.map((who) => takes[who]),
    // What played when the later ones were recorded, whether it can be heard or not.
    hears: (i) => CAST[WHOS[i]].hears.map((who) => WHOS.indexOf(who)),
    textOf: madeText,
    plannedOf: ({ line }, before) => (line === undefined ? {} : { ...LINES[line], goesOn: before?.line === line }),
    movedAt,
  });
  openDoc(madeDoc);
  hello();
}
openPlay().catch(() => say("The voices could not be loaded. Reload the page to try again."));
