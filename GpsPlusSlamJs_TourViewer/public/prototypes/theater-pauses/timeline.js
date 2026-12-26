// The timeline: a lane for each figure, its speeches as blocks with their
// sound and words, its gaps flat between them with a grip at the end, and a
// small map of the whole play above. It says what a finger did and decides
// nothing.
import { gapAt, GRIP_S, quietBefore, sceneLength } from "./pauses.js";

/** Seconds that a phone held upright shows, and the least size of one. */
const SHOWN_S = 10;
const LEAST_PX = 28;
/** A finger this near to the edge pushes the timeline on, px. */
const EDGE_PX = 34;
const PUSH_PX_S = 130;

export const seconds = (s) => `${Math.max(0, s).toFixed(1)}\u00a0s`;
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === "button") node.type = "button";
  node.append(...children);
  return node;
}

const SVG = "http://www.w3.org/2000/svg";
/** Loudness from 0 to 1 as a shape that stands on the block's lower edge. */
export function waveOf(levels) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${levels.length - 1} 1`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", `M0 1${levels.map((v, i) => `L${i} ${(1 - v).toFixed(3)}`).join("")}L${levels.length - 1} 1Z`);
  svg.append(path);
  return svg;
}

/**
 * @param {HTMLElement} root
 * @param {{ seek(t: number): void, grab(lane, index): void, pull(by: number): void,
 *   drop(): void, letBe(): void, nudge(lane, index, by): void }} on
 */
export function createTimeline(root, on) {
  const time = el("output", "time");
  const map = el("div", "map");
  map.setAttribute("role", "slider");
  map.setAttribute("aria-label", "Moment in the play");
  map.setAttribute("aria-valuemin", "0");
  map.tabIndex = 0;
  const names = el("div", "names");
  const sheet = el("div", "sheet");
  const scroller = el("div", "scroller", sheet);
  root.append(time, map, names, scroller);
  const head = el("i", "head");
  const mapHead = el("i", "head");
  const mapView = el("i", "view");

  let parts = [];
  let model = null;
  let perS = LEAST_PX;
  let held = null;

  const place = (node, from, to) => {
    node.style.left = `${from * perS}px`;
    node.style.width = `${Math.max(1, (to - from) * perS)}px`;
  };

  /** Another recording: its lanes and blocks are made anew. */
  function open({ whos, words, waves, lanes }) {
    held = null;
    names.replaceChildren(...whos.map(({ name }) => el("span", "", name)));
    parts = lanes.map(({ speeches }, l) => {
      const mapRow = el("div", "row");
      const row = el("div", "lane");
      for (const node of [mapRow, row, names.children[l]]) node.style.setProperty("--colour", `var(--lane-${l + 1})`);
      const blocks = speeches.map((_, i) => {
        const block = el("div", "block", waveOf(waves[l][i]), el("span", "words", words[l][i]));
        const mark = el("i");
        row.append(block);
        mapRow.append(mark);
        return { block, mark };
      });
      const gaps = [...speeches, null].map((speech, i) => {
        const label = el("span", "long");
        const gap = el("div", "gap", label);
        row.prepend(gap);
        if (!speech) return { gap, label };
        const grip = el("button", "grip", el("i"));
        grip.setAttribute("role", "slider");
        grip.setAttribute("aria-label", `Gap before “${words[l][i]}”, ${whos[l].name}`);
        const change = el("span", "change");
        row.append(grip, change);
        hold(grip, l, i);
        return { gap, label, grip, change };
      });
      return { row, mapRow, blocks, gaps };
    });
    sheet.replaceChildren(...parts.map(({ row }) => row), head);
    map.replaceChildren(...parts.map(({ mapRow }) => mapRow), mapView, mapHead);
    scroller.scrollLeft = 0;
  }

  /** A finger on a grip. */
  function hold(grip, lane, index) {
    grip.addEventListener("pointerdown", (e) => {
      if (held || (e.pointerType === "mouse" && e.button !== 0) || model.isLocked) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      held = { id: e.pointerId, lane, index, x: e.clientX, now: e.clientX, scroll: scroller.scrollLeft, isPull: false };
      on.grab(lane, index);
    });
    grip.addEventListener("pointermove", (e) => {
      if (held?.id !== e.pointerId) return;
      held.now = e.clientX;
      if (!held.isPull && Math.abs(held.now - held.x) < 3) return;
      held.isPull = true;
      tell();
    });
    const end = (isDone) => (e) => {
      if (held?.id !== e.pointerId) return;
      const { isPull } = held;
      held = null;
      if (isPull && isDone) on.drop();
      else on.letBe();
    };
    grip.addEventListener("pointerup", end(true));
    grip.addEventListener("pointercancel", end(false));
    grip.addEventListener("lostpointercapture", end(false));
    grip.addEventListener("click", (e) => e.stopPropagation());
    grip.addEventListener("keydown", (e) => {
      const by = { ArrowLeft: -0.1, ArrowRight: 0.1, PageDown: -1, PageUp: 1 }[e.key];
      if (!by || model.isLocked) return;
      e.preventDefault();
      on.nudge(lane, index, by);
    });
  }
  const tell = () => on.pull((held.now - held.x + scroller.scrollLeft - held.scroll) / perS);

  // A tap beside the grips goes there; a finger that slides moves the lanes.
  sheet.addEventListener("click", (e) => on.seek((e.clientX - sheet.getBoundingClientRect().left) / perS));
  let isOnMap = false;
  const mapSeek = (e) => {
    const box = map.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * model.totalS;
    on.seek(t, true);
    lookAt(t);
  };
  map.addEventListener("pointerdown", (e) => {
    isOnMap = true;
    map.setPointerCapture(e.pointerId);
    mapSeek(e);
  });
  map.addEventListener("pointermove", (e) => isOnMap && mapSeek(e));
  for (const type of ["pointerup", "pointercancel"]) map.addEventListener(type, () => {
    if (!isOnMap) return;
    isOnMap = false;
    on.arrive();
  });
  map.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -0.5, ArrowRight: 0.5, PageDown: -5, PageUp: 5 }[e.key];
    if (!step) return;
    e.preventDefault();
    on.seek(model.t + step);
    lookAt(model.t);
  });
  let follows = true;
  for (const type of ["pointerdown", "wheel"]) scroller.addEventListener(type, () => (follows = false), { passive: true });
  scroller.addEventListener("scroll", () => drawView(), { passive: true });

  function lookAt(t, part = 0.5) {
    scroller.scrollLeft = t * perS - part * scroller.clientWidth;
  }
  function drawView() {
    if (!model) return;
    const shown = model.totalS * perS;
    mapView.style.left = `${Math.min(100, (100 * scroller.scrollLeft) / shown)}%`;
    mapView.style.width = `${Math.min(100, (100 * scroller.clientWidth) / shown)}%`;
  }

  function render(next = model) {
    if (!next) return;
    // The same moment stays at the left edge when a second gets another size.
    const left = scroller.scrollLeft / perS;
    const size = Math.max(LEAST_PX, scroller.clientWidth / Math.max(SHOWN_S, 0.021 * scroller.clientWidth));
    const isOther = Math.abs(size - perS) > 0.01;
    perS = size;
    model = { t: 0, ...model, ...next, totalS: sceneLength(next.lanes) };
    const { lanes, moved, focus, changes = [], stoppedBy, isLocked } = model;
    // Room behind the end, so that a shorter play does not jump under a finger.
    sheet.style.width = `${model.totalS * perS + scroller.clientWidth * 0.6}px`;
    root.classList.toggle("pulls", Boolean(moved));
    root.classList.toggle("locked", Boolean(isLocked));
    parts.forEach(({ blocks, gaps }, l) => {
      const lane = lanes[l];
      blocks.forEach(({ block, mark }, i) => {
        const { at, len } = lane.speeches[i];
        place(block, at, at + len);
        block.classList.toggle("moves", Boolean(moved) && i >= moved[l]);
        mark.style.left = `${(100 * at) / model.totalS}%`;
        mark.style.width = `${(100 * len) / model.totalS}%`;
      });
      gaps.forEach(({ gap, label, grip, change }, i) => {
        const { at, to, from, till } = gapAt(lane, i);
        place(gap, at, to);
        const long = to - at;
        const heardS = grip ? quietBefore(lane, i) : 0;
        label.textContent = long * perS > 46 && grip ? seconds(heardS) : "";
        gap.classList.toggle("stops", stoppedBy === l && !model.passes && moved?.[l] === i);
        gap.classList.toggle("focus", focus?.lane === l && focus.index === i);
        if (!grip) return;
        // One that was long keeps its grip when it is pulled short.
        grip.hidden = Math.max(long, till - from) <= GRIP_S;
        grip.style.left = `${to * perS}px`;
        grip.classList.toggle("focus", focus?.lane === l && focus.index === i);
        grip.classList.toggle("stopped", stoppedBy !== null && stoppedBy !== undefined && focus?.lane === l && focus.index === i);
        grip.setAttribute("aria-valuenow", heardS.toFixed(1));
        grip.setAttribute("aria-valuetext", seconds(heardS));
        const mine = changes.find((c) => c.lane === l && c.index === i);
        change.hidden = !mine;
        if (mine) {
          change.textContent = `${mine.from < 0 ? `${seconds(-mine.from)} at once` : seconds(mine.from)} → ${seconds(mine.to)}`;
          change.style.left = `${to * perS}px`;
        }
      });
    });
    map.setAttribute("aria-valuemax", model.totalS.toFixed(1));
    if (isOther) scroller.scrollLeft = left * perS;
    drawView();
  }
  new ResizeObserver(() => render()).observe(scroller);

  return {
    open,
    render,
    lookAt,
    follow: () => (follows = true),
    /** Every frame. */
    frame(t, isPlaying, dt) {
      if (!model) return;
      model.t = t;
      head.style.translate = `${t * perS}px`;
      mapHead.style.left = `${(100 * Math.min(t, model.totalS)) / model.totalS}%`;
      const shown = `${clock(t)}.${Math.floor((t * 10) % 10)}`;
      if (time.textContent !== shown) {
        time.textContent = shown;
        map.setAttribute("aria-valuenow", t.toFixed(1));
        map.setAttribute("aria-valuetext", shown);
      }
      if (isPlaying && follows) {
        const x = t * perS - scroller.scrollLeft;
        const wide = scroller.clientWidth;
        // It is let run to the middle first; then the lanes go along.
        if (x < 0 || x > wide) lookAt(t, 0.3);
        else if (x > wide * 0.55) scroller.scrollLeft += x - wide * 0.55;
      }
      if (held?.isPull) {
        const box = scroller.getBoundingClientRect();
        const push = held.now > box.right - EDGE_PX ? 1 : held.now < box.left + EDGE_PX ? -1 : 0;
        const before = scroller.scrollLeft;
        if (push) scroller.scrollLeft += push * PUSH_PX_S * dt;
        if (scroller.scrollLeft !== before) tell();
      }
    },
  };
}
