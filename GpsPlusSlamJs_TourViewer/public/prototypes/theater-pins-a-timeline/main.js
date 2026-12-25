// The page: which moment is shown, which figure is at hand, and what each
// action does to the pins. The pins' maths is in pins.js.
import { createHistory } from "./history.js";
import { FIGURES, LENGTH_S, RECORDED, levelOf, lineAt } from "./performance.js";
import { PIN_NEAR_S, airStretches, changePin, figureAt, jumpsBetween, pinAt, placeAt, prepareTake, removePin } from "./pins.js";
import { mountRoom } from "./room.js";
import { groundAt, topAt } from "./set.js";
import { clock, createStrip, el } from "./strip.js";

const TILT_MAX = 0.65;
const SIZE_LOG_MAX = Math.log(3);
/** A tilt this near to upright is upright, part of the pad. */
const UPRIGHT = 0.12;
const RAD = Math.PI / 180;

const $ = (selector) => document.querySelector(selector);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const WHOS = Object.keys(FIGURES);
const NO_PINS = Object.freeze({ squirrel: Object.freeze([]), king: Object.freeze([]) });
const takes = Object.fromEntries(WHOS.map((who) => [who, prepareTake(RECORDED[who], LENGTH_S)]));
const other = (who) => WHOS.find((o) => o !== who);

const history = createHistory(NO_PINS);
let t = 0;
let isPlaying = false;
let selected = "squirrel";
/** What the strip at the pin asks for now: null, "look" or "tilt". */
let asks = null;
let isExample = false;
/** The pins while a finger still changes them. */
let preview = null;
let gesture = null;
/** The last thing done, in words, until the play head moves. */
let note = "";
let isSeek = true;

const pins = () => preview ?? (isExample ? EXAMPLE : history.now);
const contextOf = (who) => ({ groundAt, sizeM: FIGURES[who].sizeM, whereIs });
function whereIs(who, at) {
  const { x, z, y, size } = figureAt(takes[who], pins()[who], at, { groundAt });
  return { x, z, headY: y + room.headY(who) * size };
}
const figure = (who, at = t) => figureAt(takes[who], pins()[who], at, contextOf(who));
const activePin = () => (isPlaying ? null : pinAt(pins()[selected], t));

/** The finished example: floor, table, chair, and nothing recorded again. */
const EXAMPLE = Object.freeze({
  squirrel: [
    [2, { x: -0.45, y: 0, z: 0.95 }, {}],
    [7.6, { x: 0.02, y: 0.62, z: -0.05 }, { lookAt: "king" }],
    [14.6, { x: 1.08, y: 0.45, z: 0.06 }, { lookAt: "king", logSize: Math.log(1.12) }],
  ].reduce(
    (all, [at, place, more]) => changePin(takes.squirrel, placeAt(takes.squirrel, all, at, place, { groundAt }), at, more),
    [],
  ),
  king: [],
});
const EXAMPLE_SAYS = [
  [0, "Pin 1: it starts on the floor."],
  [5.6, "Pin 2: the middle of the table. The jump comes by itself."],
  [12.4, "Pin 3: the chair, and a little bigger."],
  [17, "Three pins. The recording is still the same one."],
];

// ---- changing pins ----
/** What a pin at `t` would be, with `change`. */
const changed = (who, change) => ({ ...pins(), [who]: changePin(takes[who], pins()[who], t, change, contextOf(who)) });

/** Keeps `next` as one step that can be undone. */
function keep(next, label, says) {
  preview = null;
  history.change(next, { label, at: t });
  note = says;
  render();
}

function pinned(who, base) {
  const { the } = FIGURES[who];
  const count = pins()[who].length;
  if (count === base[who].length) return `Moved the pin at ${clock(t)}.`;
  if (count === 1) {
    const hangs = airStretches(takes[who], pins()[who], groundAt).length > 0;
    return `Pinned. The whole path of ${the} moved along.${hangs ? " Where the strip is striped, it now hangs in the air." : ""}`;
  }
  const list = pins()[who];
  const at = list.findIndex((pin) => pin.t === t);
  const [a, b] = at === 0 ? list : [list[at - 1], list[at]];
  const jump = jumpsBetween(takes[who], a, b);
  if (jump && !jump.isHop) return `Pinned at ${clock(t)}.`;
  const way = jump ? "jumps" : "walks";
  return `Pinned at ${clock(t)}. From pin to pin it ${way} by itself.`;
}

function pause() {
  if (!isPlaying) return;
  isPlaying = false;
  // A stop right beside a pin means the pin.
  const near = pins()[selected].find((pin) => Math.abs(pin.t - t) < PIN_NEAR_S);
  // Else to a whole hundredth: a tap on a dot goes to one, and has to find
  // the pin that is made here.
  seek(near ? near.t : t);
}
function seek(to) {
  t = Math.round(clamp(to, 0, LENGTH_S) * 100) / 100;
  isSeek = true;
  asks = null;
  note = "";
  render();
}
function select(who) {
  if (asks === "look" && who !== selected) {
    keep(changed(selected, { lookAt: who }), "the look", `Looks at ${FIGURES[who].the} from here to the next pin.`);
    asks = null;
  } else {
    if (who !== selected) note = "";
    selected = who;
  }
  render();
}

const room = mountRoom({
  selected: () => selected,
  canPinch: () => (isPlaying || isExample ? null : selected),
  tap(who) {
    if (isExample) return;
    pause();
    if (who) select(who);
    else asks = null;
    render();
  },
  grab(who) {
    if (isExample) return;
    pause();
    asks = null;
    selected = who;
    note = "";
    gesture = { base: pins() };
  },
  drag(point) {
    if (!gesture) return;
    preview = { ...gesture.base, [selected]: placeAt(takes[selected], gesture.base[selected], t, point, contextOf(selected)) };
    gesture.on = topAt(point.x, point.z)?.name ?? "floor";
    render();
  },
  drop() {
    if (gesture && preview) keep(preview, "the move", pinned(selected, gesture.base));
    gesture = preview = null;
    render();
  },
  pinch() {
    const now = figure(selected);
    const pin = changePin(takes[selected], pins()[selected], t, {}, contextOf(selected)).find((p) => p.t === t);
    // A figure that is turned by hand no longer looks at anyone; its turn
    // goes on from where the look had brought it.
    const own = takes[selected].sample(t).yaw;
    gesture = { base: pins(), logSize: pin.logSize, yaw: wrap(now.yaw - own), turn: 0 };
    asks = null;
  },
  size(factor, turn) {
    if (!gesture) return;
    const logSize = clamp(gesture.logSize + Math.log(factor), -SIZE_LOG_MAX, SIZE_LOG_MAX);
    Object.assign(gesture, { size: Math.exp(logSize), turn });
    const change = turn === 0 ? { logSize } : { logSize, yaw: gesture.yaw + turn, lookAt: null };
    preview = { ...gesture.base, [selected]: changePin(takes[selected], gesture.base[selected], t, change, contextOf(selected)) };
    render();
  },
  pinched() {
    if (gesture && preview) keep(preview, "size and turn", `Size and turn are held by the pin at ${clock(t)}.`);
    gesture = preview = null;
    render();
  },
});

const strip = createStrip($(".lanes"), {
  hold: () => {
    pause();
    asks = null;
    render();
  },
  seek,
  select: (who) => select(who),
  goTo(who, pin) {
    if (!isExample) selected = who;
    seek(pin.t);
  },
});

// ---- the few actions at the pin ----
const ICONS = {
  look: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  tilt: '<circle cx="12" cy="10" r="6"/><path d="M4 18c2 3 14 3 16 0M4 18l1 3M20 18l-1 3"/>',
  remove: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  undo: '<path d="M8 5L3 10l5 5M3 10h11a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="M16 5l5 5-5 5M21 10H10a6 6 0 0 0 0 12h3"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="5"/>',
};
const icon = (name) => {
  const span = el("span", "icon");
  span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  return span;
};
function chip(name, text, run, className = "") {
  const b = el("button", className, icon(name), text);
  b.addEventListener("click", run);
  return b;
}

/** The pad: where its knob is, there the head tilts. */
function tiltPad() {
  const pin = pinAt(pins()[selected], t);
  const knob = el("i");
  const pad = el("div", "pad", knob);
  pad.setAttribute("role", "img");
  pad.setAttribute("aria-label", "Drag to tilt the head");
  const show = (x, y) => {
    knob.style.left = `${50 + 38 * x}%`;
    knob.style.top = `${50 + 38 * y}%`;
  };
  // The knob goes where the head's top goes on the screen: seen from the
  // front, a roll to the picture's right is a negative one.
  const rollSign = Math.cos(figure(selected).yaw) > 0 ? -1 : 1;
  show((rollSign * (pin?.roll ?? 0)) / TILT_MAX, -(pin?.nod ?? 0) / TILT_MAX);
  let base = null;
  pad.addEventListener("pointerdown", (e) => {
    base = pins();
    pad.setPointerCapture(e.pointerId);
    move(e);
  });
  const move = (e) => {
    if (!base) return;
    const box = pad.getBoundingClientRect();
    let x = ((e.clientX - box.left) / box.width - 0.5) / 0.38;
    let y = ((e.clientY - box.top) / box.height - 0.5) / 0.38;
    const out = Math.max(1, Math.hypot(x, y));
    x /= out;
    y /= out;
    if (Math.hypot(x, y) < UPRIGHT) x = y = 0;
    show(x, y);
    const change = { roll: rollSign * x * TILT_MAX, nod: -y * TILT_MAX };
    preview = { ...base, [selected]: changePin(takes[selected], base[selected], t, change, contextOf(selected)) };
    drawPaths();
  };
  pad.addEventListener("pointermove", move);
  for (const end of ["pointerup", "pointercancel"]) {
    pad.addEventListener(end, () => {
      if (base && preview) keep(preview, "the head's tilt", `The head's tilt is held by the pin at ${clock(t)}.`);
      base = null;
    });
  }
  return pad;
}

function bubbleParts() {
  const pin = activePin();
  const them = FIGURES[other(selected)];
  if (asks === "look") {
    const cancel = el("button", "", "Cancel");
    cancel.addEventListener("click", () => ((asks = null), render()));
    return [
      el("p", "", `Tap who ${FIGURES[selected].the} should look at.`),
      chip("look", them.name, () => select(other(selected)), "lit"),
      cancel,
    ];
  }
  if (asks === "tilt") {
    const done = el("button", "lit", "Done");
    done.addEventListener("click", () => ((asks = null), render()));
    return [el("p", "", "Drag the knob. The head follows."), tiltPad(), done];
  }
  if (!pin) {
    return [chip("add", "Pin here", () => keep(changed(selected, {}), "the pin", `Held as it is at ${clock(t)}.`))];
  }
  const looks = pin.lookAt
    ? chip("look", `At ${them.name}`, () => keep(changed(selected, { lookAt: null }), "the look", "Looks where you looked while acting."), "on")
    : chip("look", "Look at", () => ((asks = "look"), render()));
  looks.setAttribute("aria-pressed", String(Boolean(pin.lookAt)));
  const isTilted = pin.nod !== 0 || pin.roll !== 0;
  return [
    looks,
    chip("tilt", "Tilt head", () => ((asks = "tilt"), render()), isTilted ? "on" : ""),
    chip("remove", "Remove", () => {
      const label = `the pin at ${clock(t)}`;
      keep({ ...pins(), [selected]: removePin(pins()[selected], pin.id) }, `removing ${label}`, `Removed ${label}.`);
    }),
  ];
}

function hintNow() {
  const { the } = FIGURES[selected];
  if (gesture?.on) return `On the ${gesture.on}, at ${clock(t)}`;
  if (isExample) return `Example. ${EXAMPLE_SAYS.findLast(([from]) => from <= t)[1]}`;
  if (isPlaying) return "";
  if (asks) return "";
  if (note) return note;
  const hangs = strips[selected].air.some(({ from, to }) => from - 0.05 <= t && t <= to + 0.05);
  if (hangs) return `Here ${the} hangs in the air. Drag it down onto something.`;
  if (activePin()) return `Drag it to move this pin. Two fingers turn and size it.`;
  if (pins()[selected].length === 0 && t === 0) return `Play, and stop where ${the} is in the wrong place.`;
  return `Drag ${the} to where it belongs at ${clock(t)}.`;
}

// ---- showing it ----
let strips = {};
function drawPaths() {
  strips = Object.fromEntries(
    WHOS.map((who) => {
      const list = pins()[who];
      const jumps = list.slice(1).map((pin, i) => jumpsBetween(takes[who], list[i], pin));
      return [who, { pins: list, jumps: jumps.filter((jump) => jump?.isHop), air: airStretches(takes[who], list, groundAt) }];
    }),
  );
  const moments = Array.from({ length: LENGTH_S * 10 + 1 }, (_, i) => i / 10);
  room.showWay(
    moments.map((at) => figure(selected, at)),
    pins()[selected].length ? moments.map((at) => takes[selected].sample(at)) : [],
    pins()[selected].map((pin) => figure(selected, pin.t)),
  );
}

let bubbleKey = "";
function render() {
  drawPaths();
  strip.render({ t, lanes: strips, selected, active: activePin(), isExample });
  $("#hint").textContent = hintNow();
  $("#hint").hidden = !$("#hint").textContent;
  const play = $("#play");
  play.replaceChildren(icon(isPlaying ? "pause" : "play"));
  play.setAttribute("aria-label", isPlaying ? "Pause" : "Play");

  /** Undo and redo go to the moment they change, so that it is seen. */
  const step = (name, what) => {
    if (!what || isExample) return [];
    const word = name === "undo" ? "Undo" : "Redo";
    const b = chip(name, word, () => {
      isPlaying = false;
      const { label, at } = history[name]();
      seek(at);
      note = `${name === "undo" ? "Undone" : "Done again"}: ${label}.`;
      render();
    });
    b.setAttribute("aria-label", `${word} ${what.label}`);
    return [b];
  };
  $(".back").replaceChildren(...step("undo", history.undoable));
  $(".side").replaceChildren(...step("redo", history.redoable));
  $("#show").textContent = isExample ? "Back to mine" : "Show me";
  $("#show").classList.toggle("lit", isExample);
  $("#over").hidden = isExample || (history.now === NO_PINS && t === 0);

  const bubble = $("#bubble");
  bubble.hidden = isPlaying || isExample || Boolean(gesture);
  const pin = activePin();
  const key = [bubble.hidden, asks, selected, pin?.id, pin?.lookAt, pin?.nod, pin?.roll, asks || pin ? "" : t].join();
  if (!bubble.hidden && key !== bubbleKey) {
    bubble.className = pin || asks ? "" : "free";
    bubble.replaceChildren(...bubbleParts());
  }
  bubbleKey = key;
  document.body.dataset.asks = asks ?? "";
  document.body.classList.toggle("playing", isPlaying);
}

function placeBubble() {
  const bubble = $("#bubble");
  if (bubble.hidden) return;
  const x = strip.headX();
  const half = bubble.offsetWidth / 2;
  const left = clamp(x, half + 8, innerWidth - half - 8);
  bubble.style.left = `${left - 8}px`;
  bubble.style.setProperty("--tail", `${clamp(x - left, 18 - half, half - 18)}px`);
}

/** What is said now, over the head of who says it. */
function placeWords() {
  const line = lineAt(t);
  const says = $("#says");
  says.hidden = !line;
  if (!line) return;
  if (says.textContent !== line.text) says.textContent = line.text;
  const { feet, top, half: wide } = room.frameOf(line.who);
  const half = says.offsetWidth / 2;
  const isLow = innerHeight <= 480;
  // No room above the head: beside it then.
  const highest = says.offsetHeight + (isLow ? 4 : 60);
  const isBeside = top.y - 12 < highest - (isLow ? 28 : 0);
  const side = line.who === "king" ? -1 : 1;
  says.classList.toggle("beside", isBeside);
  // Aside, so that the words do not lie over the king's face.
  const x = clamp(feet.x + (isBeside ? side * (wide + half + 10) : 0.6 * half), half + 8, innerWidth - half - (isLow ? 206 : 8));
  says.style.left = `${x}px`;
  says.style.top = `${isBeside ? Math.max(says.offsetHeight + 60, (top.y + feet.y) / 2) : Math.max(highest, top.y - 12)}px`;
  says.style.setProperty("--tail", `${clamp(feet.x - x, 16 - half, half - 16)}px`);
}

function placeBadge() {
  const badge = $("#badge");
  badge.hidden = gesture?.size === undefined;
  if (badge.hidden) return;
  const degrees = Math.round(gesture.turn / RAD);
  badge.textContent = `${Math.round(gesture.size * 100)} %${degrees ? `, turned ${Math.abs(degrees)}°` : ""}`;
  const { feet } = room.frameOf(selected);
  badge.style.left = `${clamp(feet.x, 70, innerWidth - 70)}px`;
  badge.style.top = `${feet.y + 14}px`;
}

const togglePlay = () => {
  if (isPlaying) {
    pause();
  } else {
    if (t >= LENGTH_S) t = 0;
    isPlaying = true;
    isSeek = true;
    asks = null;
    note = "";
  }
  render();
};
$("#play").addEventListener("click", togglePlay);
addEventListener("keydown", (e) => {
  if (e.key !== " " || e.target.closest("button")) return;
  e.preventDefault();
  togglePlay();
});
let mine = null;
$("#show").addEventListener("click", () => {
  if (isExample) {
    isExample = false;
    ({ selected } = mine);
    isPlaying = false;
    seek(mine.t);
    return;
  }
  mine = { t, selected };
  isExample = true;
  selected = "squirrel";
  isPlaying = false;
  seek(0);
  room.lookFromFront();
  togglePlay();
});
$("#over").addEventListener("click", () => {
  isPlaying = false;
  if (WHOS.some((who) => history.now[who].length)) history.change(NO_PINS, { label: "starting over", at: 0 });
  selected = "squirrel";
  seek(0);
  room.lookFromFront();
  if (history.undoable?.label === "starting over") note = "All pins are gone, your recording is as you acted it.";
  render();
});

const cover = () => room.setCovered($(".deck").offsetHeight + (innerHeight > 480 ? 84 : 20));
new ResizeObserver(cover).observe($(".deck"));
addEventListener("resize", cover);

render();
let shownHint = "";
let pulse = 0;
room.draw((dt) => {
  if (isPlaying) {
    t = Math.min(LENGTH_S, t + dt);
    if (t >= LENGTH_S) {
      isPlaying = false;
      render();
    }
  }
  for (const who of WHOS) room.showFigure(who, figure(who), isPlaying ? levelOf(who, t) : 0, isSeek ? 1 : dt);
  isSeek = false;
  pulse = (pulse + dt / 1.6) % 1;
  if (asks === "look") room.showRing(other(selected), "ask", pulse);
  else room.showRing(selected, isPlaying ? null : activePin() ? "pin" : isExample ? null : "free", gesture ? 0 : pulse);
  if (isExample && hintNow() !== shownHint) $("#hint").textContent = shownHint = hintNow();
  strip.frame(t);
  placeBubble();
  placeWords();
  placeBadge();
});
