// The page: one play, three ways to put its voices right. Every change is
// heard at once, from before the place that was changed.
import { createBackGuard } from "../theater-flow-shared/back-guard.js";
import { createCastView } from "../theater-pauses/cast-view.js";
import { sceneLength } from "../theater-pauses/pauses.js";
import { openMadePlay, soundOf } from "../theater-pauses/play-doc.js";
import { createPlayer } from "../theater-pauses/player.js";
import { seconds } from "../theater-pauses/timeline.js";
import { createHistory } from "../theater-pins-a-timeline/history.js";
import { crop, gapNear, gapsInOrder, pauseOf, replayOf, shift } from "./edit.js";
import { createGapDesk } from "./gap-desk.js";
import { createLanes } from "./lanes.js";

const $ = (id) => document.getElementById(id);

const VARIANTS = {
  a: { isPinned: true, hasOverview: false, movesAtOnce: false, opensGaps: false, hint: "Hold a speech, then drag it. Tap it to crop." },
  b: { isPinned: false, hasOverview: true, movesAtOnce: true, opensGaps: false, hint: "Drag a speech to move it. Tap it to crop." },
  c: { isPinned: false, hasOverview: true, movesAtOnce: true, opensGaps: true, hint: "Tap a gap to open it." },
};

const player = createPlayer();
const castView = createCastView($("stage"), $("bubbles"));
let doc = null;
let variant = "a";
let t = 0;
let isPlaying = false;
/** It played when a finger came, and goes on when it leaves. */
let resumes = false;
/** The next playing, while its sound is made. */
let soon = 0;
/** The speech with handles at its ends. */
let picked = null;
/** The place that was changed last: a speech, and `end` if that was cropped. */
let spot = null;
/** `{ spot, base, result }` while a finger changes something. */
let held = null;
/** The gap that is open large. */
let gap = null;
const muted = new Set();

const lanesNow = () => held?.result.lanes ?? doc.history.now;
const isAside = (l, i) => Boolean(doc.planned(l, i).aside);
const name = (l) => doc.whos[l].name;

// ---- sound ----

function play(from) {
  clearTimeout(soon);
  // A phone lets sound begin only from within the tap.
  player.open();
  player.stop();
  t = from;
  isPlaying = true;
  resumes = false;
  render();
  // The picture first: making the sound takes a moment.
  soon = setTimeout(() => {
    const lanes = lanesNow();
    player.play(soundOf(doc, lanes), from, sceneLength(lanes));
  }, 0);
}
function pause() {
  clearTimeout(soon);
  if (!isPlaying) return;
  isPlaying = false;
  player.stop();
  render();
}
/** Plays from before the place that was changed, until somebody stops it. */
function listen(to) {
  spot = to;
  const range = replayOf(lanesNow(), to, isAside);
  timeline.showGap(range);
  play(range.from);
}
const togglePlay = () => {
  if (isPlaying) return pause();
  if (gap) return listen(gap);
  timeline.follow();
  play(t > sceneLength(lanesNow()) - 0.2 ? 0 : t);
};

// ---- changes ----

function grab(what) {
  pause();
  resumes = false;
  const base = doc.history.now;
  held = { spot: what, base, result: { lanes: base, by: 0 } };
  if (!what.end) held.result = shift(base, what, 0);
  else picked = { lane: what.lane, index: what.index };
  render();
}
function edit(by, radius) {
  const { spot: what, base, result: last } = held;
  held.result = what.end ? crop(base, what, by) : shift(base, what, by, radius, isAside);
  const { result } = held;
  result.isStopped = what.end ? Math.abs(result.by - by) > 0.02 : result.stoppedBy !== null;
  if ((result.isNatural && !last.isNatural) || (result.isStopped && !last.isStopped)) navigator.vibrate?.(8);
  if (!VARIANTS[variant].isPinned || gap) {
    const { at, len } = result.lanes[what.lane].speeches[what.index];
    t = what.end === "end" ? at + len : at;
  }
  render();
}
function drop() {
  const { spot: what, result } = held;
  held = null;
  if (result.by !== 0) doc.history.change(result.lanes, what);
  listen(what);
}
function letBe() {
  held = null;
  render();
}
function step(way) {
  const what = doc.history[way]();
  if (!what) return;
  if (gap && !what.end) gap = { lane: what.lane, index: what.index };
  if (gap) openDesk();
  picked = what.end ? { lane: what.lane, index: what.index } : null;
  listen(what);
}
$("undo").addEventListener("click", () => step("undo"));
$("redo").addEventListener("click", () => step("redo"));
$("play").addEventListener("click", togglePlay);
$("says").addEventListener("click", () => spot && listen(spot));
$("whole").addEventListener("click", () => {
  if (variant === "a") pause();
  timeline.toggleWhole();
  render();
});

/** What the lanes ask for. */
const asks = {
  /** A finger is down; `stops`: on something that it may change. */
  down(stops) {
    if (!stops || !isPlaying) return;
    pause();
    resumes = true;
  },
  /** It is gone, and has changed nothing. */
  rest() {
    if (resumes) {
      timeline.follow();
      play(t);
    }
  },
  scrub(to) {
    if (isPlaying) asks.down(true);
    t = to;
  },
  tap(to, speech) {
    const isNew = speech && !(picked?.lane === speech.lane && picked.index === speech.index);
    picked = speech;
    timeline.follow();
    // Under a head that stands still the lanes would run away from the finger
    // that wants a handle: the first tap only picks the speech.
    if (variant === "a" && isNew) {
      resumes = false;
      return render();
    }
    play(to);
  },
  listen,
  grab,
  edit,
  drop,
  letBe() {
    letBe();
    asks.rest();
  },
  nudge(what, by) {
    grab(what);
    edit(by, 0);
    drop();
  },
  mute(l) {
    if (muted.has(l)) muted.delete(l);
    else muted.add(l);
    player.mute(l, muted.has(l));
    render();
  },
  openGap(lane, s) {
    const found = gapNear(lanesNow(), lane, s);
    if (found) openGap(found);
    else {
      timeline.follow();
      play(s);
    }
  },
};

// ---- one gap, large ----

const desk = createGapDesk($("desk"), {
  grab: () => grab(gap),
  edit,
  drop,
  letBe,
  nudge: (by) => asks.nudge(gap, by),
});
function openDesk() {
  const lanes = doc.history.now;
  const { pauseS } = pauseOf(lanes, gap, isAside);
  const least = shift(lanes, gap, -1000);
  desk.open(pauseS, pauseOf(least.lanes, gap, isAside).pauseS);
}
function openGap(which) {
  gap = which;
  picked = null;
  openDesk();
  listen(which);
}
function closeGap() {
  gap = null;
  render();
}
function goGap(way) {
  const all = gapsInOrder(lanesNow());
  const next = all[all.findIndex((one) => one.lane === gap.lane && one.index === gap.index) + way];
  if (next) openGap(next);
}
$("close").addEventListener("click", closeGap);
$("previous").addEventListener("click", () => goGap(-1));
$("next").addEventListener("click", () => goGap(1));

// ---- the picture ----

/** What the last change is, in a number and a few words. */
function sayPlace(lanes, what, how) {
  const speech = lanes[what.lane].speeches[what.index];
  if (what.end) {
    const { len, cutA = 0, cutB = 0 } = speech;
    const all = len + cutA + cutB;
    return [seconds(len), len > all - 0.05 ? `${name(what.lane)}, all that was recorded` : `${name(what.lane)}, of ${seconds(all)}`];
  }
  const { pauseS, after } = pauseOf(lanes, what, isAside);
  if (how?.isStopped) {
    if (how.passes) return [seconds(Math.abs(pauseS)), `The ${name(how.stoppedBy)} began first and stays first`];
    return [seconds(Math.abs(pauseS)), `The ${name(how.stoppedBy)} has no pause left here`];
  }
  if (after === null) return [seconds(pauseS), `before the ${name(what.lane)} begins`];
  if (pauseS < -0.05) return [seconds(-pauseS), after === what.lane ? "at once" : `${name(after)} and ${name(what.lane)} at once`];
  return [seconds(pauseS), after === what.lane ? `${name(after)} pauses` : `${name(after)}, then ${name(what.lane)}`];
}

function render() {
  if (!doc) return;
  const lanes = lanesNow();
  const what = held?.spot ?? gap ?? spot;
  const [number, words] = what ? sayPlace(lanes, what, held?.result) : ["", VARIANTS[variant].hint];
  const all = gap ? gapsInOrder(lanes) : [];
  const place = gap ? all.findIndex((one) => one.lane === gap.lane && one.index === gap.index) : -1;
  $("number").textContent = number;
  $("number").classList.toggle("stopped", Boolean(held?.result.isStopped));
  $("words").textContent = words;
  $("place").textContent = `${place + 1}/${all.length}`;
  $("says").disabled = !what;

  const pauseNow = what && !what.end ? pauseOf(lanes, what, isAside) : null;
  let heldNow = null;
  if (held) {
    const { at, len } = lanes[held.spot.lane].speeches[held.spot.index];
    const isOverlap = pauseNow && pauseNow.pauseS < -0.05;
    heldNow = {
      ...held.spot,
      moved: held.result.moved ?? null,
      stoppedBy: held.result.passes ? null : (held.result.stoppedBy ?? null),
      isNatural: Boolean(held.result.isNatural),
      isStopped: Boolean(held.result.isStopped),
      label: isOverlap ? `${number} at once` : number,
      at: pauseNow ?? { from: at, to: at + len },
    };
  }
  timeline.render({ lanes, totalS: sceneLength(lanes), picked, held: heldNow, spot: what, pause: pauseNow, muted });
  $("work").classList.toggle("has-gap", Boolean(gap));
  $("desk").hidden = !gap;
  if (gap) desk.render({ doc, lanes, gap, pause: pauseNow ?? pauseOf(lanes, gap, isAside), isNatural: heldNow?.isNatural, isStopped: heldNow?.isStopped });
  for (const id of ["close", "previous", "place", "next"]) $(id).hidden = !gap;
  $("whole").hidden = Boolean(gap);
  $("previous").disabled = place <= 0;
  $("next").disabled = place >= all.length - 1;
  $("whole").textContent = timeline.isWhole() ? "Back" : "Whole play";
  $("undo").disabled = !doc.history.undoable;
  $("redo").disabled = !doc.history.redoable;
  $("play").classList.toggle("plays", isPlaying);
  $("play").setAttribute("aria-label", isPlaying ? "Pause" : gap ? "Play this gap again" : "Play");
}

let timeline = null;
/** The same play with its changes, handled in another way. */
function use(next) {
  variant = next in VARIANTS ? next : "a";
  pause();
  [held, gap, picked] = [null, null, null];
  timeline?.destroy();
  document.body.dataset.v = variant;
  timeline = createLanes($("lanes"), VARIANTS[variant], asks);
  for (const button of document.querySelectorAll("#variants button")) button.setAttribute("aria-pressed", String(button.dataset.v === variant));
  if (!doc) return;
  timeline.open({ ...doc, lanes: doc.history.now });
  render();
}
$("variants").addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  const url = new URL(location.href);
  url.searchParams.set("v", button.dataset.v);
  history.replaceState(history.state, "", url);
  use(button.dataset.v);
});

// ---- the page keeps the fingers ----

for (const type of ["gesturestart", "gesturechange"]) addEventListener(type, (e) => e.preventDefault());
const guardBack = createBackGuard(() => {
  if (gap) {
    closeGap();
    return true;
  }
  if (!doc?.history.undoable) {
    history.back();
    return false;
  }
  $("number").textContent = "";
  $("words").textContent = "Go back once more to leave. Your changes are gone then.";
  return false;
});
addEventListener("click", () => (gap || doc?.history.undoable) && guardBack());
document.addEventListener("visibilitychange", () => document.hidden && pause());

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
  last = now;
  if (doc) {
    if (isPlaying && player.endS() !== null) {
      t = player.headS() ?? t;
      if (t >= player.endS() - 0.01) pause();
    }
    timeline.frame(t, isPlaying, dt);
    castView.draw({ doc, lanes: lanesNow(), t, isLoud: isPlaying || Boolean(held), hasWords: true }, dt);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

use(new URLSearchParams(location.search).get("v") ?? "a");
castView.open().catch(() => ($("no-stage").hidden = false));
openMadePlay()
  .then((made) => {
    // A step of the history is the lanes, and the place that was changed.
    doc = { ...made, history: createHistory(made.lanes) };
    use(variant);
    // The first playing should not have to wait for all of the sound.
    setTimeout(() => soundOf(doc, lanesNow()), 200);
  })
  .catch(() => ($("words").textContent = "The voices could not be loaded. Reload the page to try again."));
