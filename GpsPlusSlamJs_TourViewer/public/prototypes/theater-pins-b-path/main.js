// The page: fingers, the ring at the squirrel, the time line. The mathematics
// is in motion.js, the take in recording.js; neither is ever changed here.
// What the person made is one list of pins, and every change can be undone.
import { createPlayer } from "../theater-flow-shared/fake-takes.js";
import { createFigure, SIZES } from "./figures.js";
import { createMotion, pinNear, withoutPin, withPin } from "./motion.js";
import { kingAt, LENGTH_S, lineAt, loudAt, squirrelAt } from "./recording.js";
import { createRoom } from "./room.js";
import { surfaceAt, topAt } from "./surfaces.js";
import { createMark, createTrail } from "./trail.js";

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** A thumb's reach around a small figure or a point of the trail, px. */
const THUMB_PX = 34;
/** Two fingers whose middle is this close to the squirrel mean it, px. */
const PAIR_PX = 130;
const SIZE = Object.freeze({ min: 0.5, max: 2 });
/** Radians per px on the turn and the tilt handle. */
const TURN_PER_PX = 0.016;
const TILT_PER_PX = 0.009;
const TILT_MAX = 0.8;
/** A start this far above the ground is in the air. */
const IN_THE_AIR_M = 0.08;

const $ = (selector) => document.querySelector(selector);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Minutes and seconds; a moment just short of a second is that second. */
const clock = (exact) => {
  const s = Math.floor(exact + 0.05);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const NAMES = { squirrel: "Squirrel", king: "King" };

const motion = createMotion({
  track: squirrelAt,
  lengthS: LENGTH_S,
  surfaceAt,
  targets: { king: (t) => ({ ...kingAt(t), headM: 0.8 * SIZES.king }) },
});
const player = createPlayer([{ startS: 0, lengthS: LENGTH_S }]);
const room = createRoom($("canvas.room"));
const trail = createTrail(room.scene);
const mark = createMark(room.scene);
const squirrel = createFigure("squirrel");
const king = createFigure("king");
const offered = createFigure("squirrel", { ghost: true });
room.scene.add(squirrel.object3d, king.object3d, offered.object3d);
const ghosts = [];

const example = (() => {
  let pins = withPin(motion, [], 1, { x: -0.5, y: 0, z: 0.62 });
  pins = withPin(motion, pins, 8, { x: 0, y: 0.48, z: -0.4, lookAt: "king" });
  return withPin(motion, pins, 15.4, { x: 0.76, y: 0.34, z: 0.3, lookAt: null });
})();
const EXAMPLE_WORDS = [
  "Pin 1: it starts on the floor.",
  "Pin 2: it hops up and lands in the middle of the table.",
  "Pin 3: over to the chair. Everything acted stays.",
];

const state = {
  pins: [],
  /** The lists of pins before each change. */
  past: [],
  example: false,
  /** The ring is open around the squirrel. */
  held: false,
  /** Waiting for a tap on whom it shall look at. */
  picking: false,
  /** What the finger does now: null, "move", "turn", "tilt", "pair", "orbit", "zoom", "gaze". */
  doing: null,
  words: "Play it. Stop where the squirrel is in the wrong place.",
  pulseS: 1,
};
let runs = [];
let stale = true;

const pinsNow = () => (state.example ? example : state.pins);
const pinHere = () => pinNear(pinsNow(), player.time);
const poseNow = () => motion.poseAt(pinsNow(), player.time);

// ---- changes ----

function change(pins) {
  state.past.push(state.pins);
  state.pins = pins;
  stale = true;
}
/** Puts the squirrel at this moment. `before` is the list at the start of a
 *  finger's way, so that one way is one step back. */
function put(what, before) {
  if (state.past.at(-1) !== before) state.past.push(before);
  state.pins = withPin(motion, state.pins, player.time, what);
  stale = true;
}
function tellPinned(before) {
  const here = pinHere();
  if (!here) return;
  state.pulseS = 0;
  const count = state.pins.length;
  const at = clock(here.t);
  if (count === before.length) state.words = `Pin at ${at} changed.`;
  else if (count === 1) state.words = `Pinned at ${at}. With one pin, the whole path moves along.`;
  else {
    const hop = motion.pathOf(state.pins).jumps.some((jump) => jump.to === here.t);
    state.words = `Pinned at ${at}. ${hop ? "It gets here by itself, hopping." : "The path bends between the pins."}`;
  }
}
/** Stops the play and takes hold of the squirrel; near a pin, at that pin. */
function hold(t = player.time) {
  player.pause();
  player.seek(pinNear(pinsNow(), t)?.t ?? t);
  state.held = !state.example;
  state.picking = false;
  document.body.classList.remove("fresh");
  const here = pinHere();
  if (state.example) state.words = "This is the example. Go back to yours to move the squirrel.";
  else if (here) state.words = `Pin at ${clock(here.t)}. Drag the squirrel to change it.`;
  else if (state.pins.length === 0) state.words = "Drag the squirrel to where it belongs at this moment.";
  else state.words = "Drag the squirrel to add a pin at this moment.";
}
function look(who) {
  const before = state.pins;
  put({ lookAt: who }, before);
  state.picking = false;
  tellPinned(before);
  state.words = who ? `From ${clock(player.time)} on it looks at the ${NAMES[who]}.` : "It looks where you acted it to look.";
}
function play() {
  state.held = state.picking = false;
  document.body.classList.remove("fresh");
  player.play(player.time >= LENGTH_S - 0.05 ? 0 : player.time);
}

const ACTIONS = {
  undo() {
    state.pins = state.past.pop();
    state.words = "Undone.";
    state.picking = false;
    stale = true;
  },
  over() {
    change([]);
    player.pause();
    player.seek(0);
    state.held = state.picking = false;
    state.words = "All pins are gone, your recording is as you acted it.";
  },
  example() {
    state.example = !state.example;
    state.held = state.picking = false;
    stale = true;
    player.seek(0);
    if (state.example) play();
    else {
      player.pause();
      state.words = "Your turn: stop at a moment and drag the squirrel.";
    }
  },
  remove() {
    change(withoutPin(state.pins, pinHere().id));
    state.words = "Pin removed.";
  },
};
for (const button of document.querySelectorAll("header [data-do], .undo, [data-do='remove']")) {
  button.addEventListener("click", () => ACTIONS[button.dataset.do]());
}
$(".play").addEventListener("click", () => (player.playing ? hold() : play()));

// ---- what is under a finger ----

const feetToHead = (pose, sizeM) => {
  const feet = room.toScreen(pose);
  const head = room.toScreen({ ...pose, y: pose.y + sizeM * (pose.size ?? 1) });
  return { feet, head, x: (feet.x + head.x) / 2, y: (feet.y + head.y) / 2, tall: Math.abs(feet.y - head.y) };
};
const onFigure = (pose, sizeM, at) => {
  const { x, y, tall } = feetToHead(pose, sizeM);
  const high = Math.max(THUMB_PX, tall / 2 + 10);
  const wide = Math.max(THUMB_PX, tall * 0.32);
  return Math.abs(at.x - x) < wide && Math.abs(at.y - y) < high;
};
/** The recorded start, offered as a place once the path has left the ground. */
function offeredStart() {
  if (state.example || state.pins.length !== 1 || player.playing || state.doing || state.picking) return null;
  const start = motion.poseAt(state.pins, 0);
  return start.y - surfaceAt(start.x, start.z) > IN_THE_AIR_M ? { ...motion.poseAt([], 0), rise: 0 } : null;
}
/** The moment of the trail near a point of the screen, or null. A place where
 *  it stands for long gives its middle. */
function momentAt(at) {
  let best = { px: THUMB_PX, t: null };
  for (const run of runs) {
    for (const p of run.points) {
      const s = room.toScreen(p);
      const px = Math.hypot(s.x - at.x, s.y - at.y);
      if (px < best.px) best = { px, t: run.kind === "stand" ? (run.from + run.to) / 2 : p.t };
    }
  }
  return best.t;
}
/** The King's face: his picture leans to where he looks. */
function kingFace() {
  const { x, z, yaw } = kingAt(player.time);
  return { x: x - 0.16 * Math.sin(yaw), y: 0.79 * SIZES.king, z: z - 0.16 * Math.cos(yaw) };
}
function under(at) {
  if (state.picking) return onFigure(kingAt(player.time), SIZES.king, at) ? { king: true } : {};
  if (onFigure(poseNow(), SIZES.squirrel, at)) return { t: player.time };
  const start = offeredStart();
  if (start && onFigure(start, SIZES.squirrel, at)) return { offer: true };
  const pin = pinsNow().find((o) => onFigure(motion.poseAt(pinsNow(), o.t), SIZES.squirrel, at));
  if (pin) return { t: pin.t };
  if (onFigure(kingAt(player.time), SIZES.king, at)) return { king: true };
  return { moment: momentAt(at) };
}
function tap(target) {
  if (state.picking) {
    if (target.king) look("king");
    else {
      state.picking = false;
      state.words = "Nobody chosen.";
    }
  } else if (target.t !== undefined) hold(target.t);
  else if (target.offer) {
    const before = state.pins;
    player.seek(0);
    // As it was acted: nothing of the other pin comes along.
    const { x, y, z } = squirrelAt(0);
    put({ x, y, z, turn: 0, logSize: 0, nod: 0, roll: 0, lookAt: null }, before);
    state.held = true;
    tellPinned(before);
    state.words = "Pinned: it starts on the floor and hops up by itself.";
  } else if (target.king) {
    if (!player.playing) state.words = "The King plays along. The squirrel is the one to move.";
  } else if (target.moment !== null) hold(target.moment);
  else if (!player.playing) {
    state.held = false;
    state.words = "Tap the squirrel, or a point of its path.";
  }
}

// ---- fingers on the room ----

const canvas = $("canvas.room");
const fingers = new Map();
let one = null;
let pair = null;

const pairOf = () => {
  const [a, b] = fingers.values();
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    apart: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
};
/** The parts of the correction as they are now, to change from. */
const partsNow = () => motion.correctionAt(state.pins, player.time);

function startMove(at) {
  hold(one.target.t);
  if (state.example) return "orbit";
  const { feet } = feetToHead(poseNow(), SIZES.squirrel);
  one.before = state.pins;
  one.grip = { x: feet.x - at.x, y: feet.y - at.y };
  return "move";
}

canvas.addEventListener("pointerdown", (e) => {
  const at = { x: e.clientX, y: e.clientY };
  fingers.set(e.pointerId, at);
  canvas.setPointerCapture(e.pointerId);
  if (fingers.size === 1) one = { from: at, last: at, target: under(at) };
  if (fingers.size !== 2) return;
  const now = pairOf();
  const { x, y } = feetToHead(poseNow(), SIZES.squirrel);
  const meansIt = one?.target.t === player.time || Math.hypot(now.x - x, now.y - y) < PAIR_PX;
  if (meansIt && !state.example && !state.picking) {
    // A second finger while moving goes on from the same step back.
    const before = one?.before ?? state.pins;
    if (state.doing !== "move") hold();
    const { turn, logSize } = partsNow();
    pair = { ...now, before, turn, logSize, turned: 0, lastAngle: now.angle };
    state.doing = "pair";
  } else {
    pair = now;
    state.doing = "zoom";
  }
  one = null;
});
canvas.addEventListener("pointermove", (e) => {
  if (!fingers.has(e.pointerId)) return;
  const at = { x: e.clientX, y: e.clientY };
  fingers.set(e.pointerId, at);
  if (state.doing === "zoom" && fingers.size === 2) {
    const now = pairOf();
    room.zoom(now.apart / pair.apart);
    room.orbit(now.x - pair.x, now.y - pair.y);
    pair = now;
  } else if (state.doing === "pair" && fingers.size === 2) {
    const now = pairOf();
    const step = now.angle - pair.lastAngle;
    pair.turned += Math.atan2(Math.sin(step), Math.cos(step));
    pair.lastAngle = now.angle;
    const size = clamp(Math.exp(pair.logSize) * (now.apart / pair.apart), SIZE.min, SIZE.max);
    put({ turn: pair.turn - pair.turned, logSize: Math.log(size), lookAt: Math.abs(pair.turned) > 0.12 ? null : partsNow().lookAt }, pair.before);
  } else if (one) {
    if (!state.doing && Math.hypot(at.x - one.from.x, at.y - one.from.y) > TAP_PX) {
      state.doing = one.target.t !== undefined && !state.picking ? startMove(one.from) : "orbit";
    }
    if (state.doing === "orbit") room.orbit(at.x - one.last.x, at.y - one.last.y);
    if (state.doing === "move") {
      const spot = room.landingAt(at.x + one.grip.x, at.y + one.grip.y);
      if (spot) {
        put(spot, one.before);
        state.words = `On the ${topAt(spot.x, spot.z)?.name ?? "floor"}, at ${clock(player.time)}`;
      }
    }
    one.last = at;
  }
});
function lift(e) {
  if (!fingers.delete(e.pointerId)) return;
  if (e.type === "pointerup" && one && !state.doing) tap(one.target);
  if (state.doing === "move") tellPinned(one.before);
  if (state.doing === "pair" && state.pins !== pair.before) tellPinned(pair.before);
  one = null;
  // The other finger of a pair rests until it is lifted as well.
  state.doing = null;
}
for (const end of ["pointerup", "pointercancel"]) canvas.addEventListener(end, lift);
canvas.addEventListener("wheel", (e) => room.zoom(Math.exp(-e.deltaY * 0.001)), { passive: true });

// ---- the ring ----

const ring = $(".ring");
const handles = Object.fromEntries([...ring.children].map((b) => [b.dataset.do, b]));
let grip = null;
for (const kind of ["turn", "tilt", "look"]) {
  const handle = handles[kind];
  handle.addEventListener("pointerdown", (e) => {
    handle.setPointerCapture(e.pointerId);
    const { turn, nod, roll } = partsNow();
    grip = { kind, x: e.clientX, y: e.clientY, before: state.pins, turn, nod, roll, moved: false };
  });
  handle.addEventListener("pointermove", (e) => {
    if (grip?.kind !== kind) return;
    const dx = e.clientX - grip.x;
    const dy = e.clientY - grip.y;
    if (!grip.moved && Math.hypot(dx, dy) < TAP_PX) return;
    if (!grip.moved) hold();
    grip.moved = true;
    state.doing = kind === "look" ? "gaze" : kind;
    grip.at = { x: e.clientX, y: e.clientY };
    if (kind !== "look") state.words = kind === "turn" ? "Sideways turns it." : "Up and down nods, sideways tilts.";
    if (kind === "turn") put({ turn: grip.turn + dx * TURN_PER_PX, lookAt: null }, grip.before);
    if (kind === "tilt") {
      const by = (start, way) => clamp(start + way * TILT_PER_PX, -TILT_MAX, TILT_MAX);
      put({ nod: by(grip.nod, -dy), roll: by(grip.roll, -dx) }, grip.before);
    }
  });
  handle.addEventListener("pointerup", () => {
    if (grip?.kind !== kind) return;
    const { moved, at, before } = grip;
    if (kind !== "look") {
      if (moved) tellPinned(before);
      else state.words = kind === "turn" ? "Drag sideways from here to turn it." : "Drag from here: up, down or to the side.";
    } else if (moved) {
      if (onFigure(kingAt(player.time), SIZES.king, at)) look("king");
      else state.words = "Drag the line to the King, or tap Look at.";
    } else if (partsNow().lookAt) look(null);
    else {
      state.picking = true;
      state.words = "Tap whom it shall look at.";
    }
    endGrip();
  });
  handle.addEventListener("pointercancel", endGrip);
}
function endGrip() {
  grip = null;
  state.doing = null;
}

// ---- the time line ----

const scrub = $(".scrub");
function scrubTo(clientX) {
  const { left, width } = scrub.getBoundingClientRect();
  const t = clamp((clientX - left) / width, 0, 1) * LENGTH_S;
  hold(t);
}
let scrubbing = false;
scrub.addEventListener("pointerdown", (e) => {
  scrubbing = true;
  scrub.setPointerCapture(e.pointerId);
  scrubTo(e.clientX);
});
scrub.addEventListener("pointermove", (e) => scrubbing && scrubTo(e.clientX));
for (const end of ["pointerup", "pointercancel"]) scrub.addEventListener(end, () => (scrubbing = false));
scrub.addEventListener("keydown", (e) => {
  const step = { ArrowLeft: -0.5, ArrowRight: 0.5 }[e.key];
  if (step) hold(clamp(player.time + step, 0, LENGTH_S));
});

// ---- drawing ----

const labels = $(".labels");
/** Words over points of the room: made once for each key, moved every frame. */
const shown = new Map();
function drawLabels(wanted) {
  for (const [key, el] of shown) {
    if (!wanted.some((w) => w.key === key)) {
      el.remove();
      shown.delete(key);
    }
  }
  for (const { key, look: className, text, at, dy = 0 } of wanted) {
    let el = shown.get(key);
    if (!el) {
      el = document.createElement("span");
      shown.set(key, el);
      labels.append(el);
    }
    if (el.className !== className) el.className = className;
    if (el.textContent !== text) el.textContent = text;
    const { x, y } = room.toScreen(at);
    const middle = className === "aim" ? "" : " translate(-50%, -50%)";
    // Words stay on the screen when their place is at its edge.
    const half = className === "aim" ? 0 : el.offsetWidth / 2 + 6;
    el.style.transform = `translate(${clamp(x, half, innerWidth - half).toFixed(1)}px, ${(y + dy).toFixed(1)}px)${middle}`;
  }
}

function drawRing(pose) {
  const open = state.held && !player.playing && !state.example && !state.picking && state.doing !== "move" && state.doing !== "pair" && !scrubbing;
  ring.hidden = !open;
  const { x, y, head, feet, tall } = feetToHead(pose, SIZES.squirrel);
  const radius = Math.max(76, tall / 2 + 48);
  const orbit = $(".orbit");
  orbit.style.display = open && !state.doing ? "" : "none";
  const gaze = $(".gaze");
  const target = room.toScreen(kingFace());
  const lookingAt = motion.correctionAt(pinsNow(), player.time).lookAt;
  const end = state.doing === "gaze" ? grip.at : (lookingAt && state.held) || state.picking ? target : null;
  gaze.style.display = end ? "" : "none";
  if (end) {
    const from = { x: head.x, y: head.y + (feet.y - head.y) * 0.3 };
    const bend = Math.min(60, Math.hypot(end.x - from.x, end.y - from.y) / 4);
    gaze.setAttribute("d", `M${from.x} ${from.y}Q${(from.x + end.x) / 2} ${(from.y + end.y) / 2 - bend} ${end.x} ${end.y}`);
  }
  if (!open) return;
  // Near a side of the screen the handles gather on the other one, so that
  // they never cover the squirrel.
  const beyond = Math.max(0, x + radius + 34 - innerWidth) - Math.max(0, radius + 34 - x);
  const lean = -clamp(beyond / 40, -1, 1) * 60;
  const cx = clamp(x, 40, innerWidth - 40);
  const cy = clamp(y, radius + 30, innerHeight - radius - 64);
  for (const [name, value] of [["cx", cx], ["cy", cy], ["r", radius]]) orbit.setAttribute(name, value);
  const here = pinHere();
  handles.remove.hidden = !here;
  handles.look.classList.toggle("on", Boolean(lookingAt));
  handles.look.lastElementChild.textContent = lookingAt ? `Looks at ${NAMES[lookingAt]}` : "Look at";
  for (const [kind, degrees] of [["turn", 200], ["tilt", 270], ["look", 340], ["remove", 90]]) {
    const a = ((degrees + (kind === "remove" ? lean / 4 : lean)) * Math.PI) / 180;
    handles[kind].style.transform = `translate(${cx + radius * Math.cos(a)}px, ${cy + radius * Math.sin(a)}px)`;
    handles[kind].classList.toggle("held", grip?.kind === kind && grip.moved);
  }
  ring.classList.toggle("busy", Boolean(state.doing) && state.doing !== "orbit" && state.doing !== "zoom");
}

function wordsNow() {
  if (!player.playing) return state.words;
  if (state.example) {
    const i = example.findLastIndex((pin) => player.time >= pin.t - 0.3);
    if (i >= 0 && player.time < example[i].t + 2.6) return EXAMPLE_WORDS[i];
  }
  const line = lineAt(player.time);
  return line ? `${NAMES[line.who]}: ${line.text}` : "";
}

let said = null;
let dotted = null;
function drawControls() {
  const pins = pinsNow();
  document.body.classList.toggle("playing", player.playing);
  $(".play").setAttribute("aria-label", player.playing ? "Pause" : "Play");
  const words = wordsNow();
  if (words !== said) {
    said = words;
    const p = $(".deck p");
    const [, who, text] = (player.playing && words.match(/^(King|Squirrel): (.*)$/)) || [];
    p.textContent = text ?? words;
    if (who) {
      const name = document.createElement("em");
      name.textContent = who;
      p.prepend(name);
    }
  }
  const share = `${(100 * player.time) / LENGTH_S}%`;
  $(".knob").style.left = $(".gone").style.width = share;
  $(".knob b").textContent = clock(player.time);
  scrub.setAttribute("aria-valuenow", player.time.toFixed(1));
  scrub.setAttribute("aria-valuetext", clock(player.time));
  const here = pinHere();
  const now = `${pins.map((pin) => pin.t)}|${here?.t}`;
  if (now !== dotted) {
    dotted = now;
    $(".dots").replaceChildren(
      ...pins.map((pin) => {
        const dot = document.createElement("i");
        dot.style.left = `${(100 * pin.t) / LENGTH_S}%`;
        dot.classList.toggle("at", pin === here);
        return dot;
      }),
    );
  }
  $(".undo").disabled = state.past.length === 0 || state.example;
  const [show, over] = $("header").children;
  show.textContent = state.example ? "Back to mine" : "Show me";
  show.classList.toggle("main", state.example);
  over.hidden = state.example || state.pins.length === 0;
}

/** Whether a pin puts the squirrel somewhere else than it was acted. */
const isMoved = (pin) => Math.hypot(pin.dx, pin.dy, pin.dz) > 0.05;

function drawPath(pins) {
  if (!stale) return;
  stale = false;
  ({ runs } = motion.pathOf(pins));
  trail.draw(runs);
  trail.acted(pins.some(isMoved) ? motion.pathOf([]).runs.flatMap((run) => run.points) : null);
}

/** Whether the squirrel is on a pin's place: its ghost would only blur it. */
const isAt = (pins, pin, pose) => {
  const at = motion.poseAt(pins, pin.t);
  return Math.hypot(at.x - pose.x, at.y - pose.y, at.z - pose.z) < 0.16;
};

function wantedLabels(pins, pose, start) {
  const list = pins
    .filter((pin) => !isAt(pins, pin, pose))
    .map((pin) => {
      const at = motion.poseAt(pins, pin.t);
      return { key: pin.id, look: "pin", text: clock(pin.t), at: { ...at, y: at.y + SIZES.squirrel * at.size }, dy: -16 };
    });
  for (const run of runs) {
    // A pin inside the stand already says its time.
    if (run.kind !== "stand" || pins.some((pin) => pin.t >= run.from && pin.t <= run.to)) continue;
    if (player.time >= run.from && player.time <= run.to) continue;
    list.push({ key: `stand-${run.from}`, look: "when", text: clock(run.from), at: run.points[0], dy: 20 });
  }
  if (pins.some(isMoved)) list.push({ key: "old", look: "old", text: "as you acted it", at: squirrelAt(LENGTH_S), dy: 14 });
  if (start) list.push({ key: "offer", look: "offer", text: "Start down here?", at: { ...start, y: SIZES.squirrel }, dy: -20 });
  if (state.picking) list.push({ key: "aim", look: "aim", text: "", at: kingFace() });
  return list;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (player.tick(dt)) {
    state.words = state.example
      ? "That was it: three pins. Now go back to yours."
      : "The end. Tap a point of the path to change something there.";
  }
  const pins = pinsNow();
  const here = pinHere();
  const pose = poseNow();
  const viewer = room.camera.position;
  room.place();
  drawPath(pins);
  squirrel.show(pose, player.playing ? loudAt("squirrel", player.time) : 0, dt, viewer, Math.min(pose.y, surfaceAt(pose.x, pose.z)));
  king.show(kingAt(player.time), player.playing ? loudAt("king", player.time) : 0, dt, viewer, 0);
  while (ghosts.length < pins.length) {
    ghosts.push(createFigure("squirrel", { ghost: true }));
    room.scene.add(ghosts.at(-1).object3d);
  }
  ghosts.forEach((ghost, i) => {
    const pin = pins[i];
    ghost.object3d.visible = Boolean(pin) && !isAt(pins, pin, pose);
    if (!ghost.object3d.visible) return;
    const at = { ...motion.poseAt(pins, pin.t), rise: 0 };
    ghost.show(at, 0, dt, viewer, at.y);
  });
  const start = offeredStart();
  offered.object3d.visible = start !== null;
  if (start) {
    offered.show(start, 0, dt, viewer, 0);
    offered.material.opacity = 0.45 + 0.2 * Math.sin(now / 230);
  }
  state.pulseS = Math.min(1, state.pulseS + dt / 0.45);
  mark.show(player.playing || !(state.held || state.doing) || state.example ? null : pose, Boolean(here), 1 - state.pulseS || 0);
  drawLabels(wantedLabels(pins, pose, start));
  drawRing(pose);
  drawControls();
  room.draw();
  requestAnimationFrame(frame);
}
document.body.classList.add("fresh");
requestAnimationFrame(frame);

/** For checking the page from outside. */
window.__pins = { state, player, motion, room, poseNow, kingAt };
