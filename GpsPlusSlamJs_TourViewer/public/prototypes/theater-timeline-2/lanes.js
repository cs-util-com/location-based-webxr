// The timeline: time marks, a lane for each figure, and in two variants a small
// picture of the whole play above. It turns fingers into moves of the view or
// into questions for the page, draws what it is given, and decides nothing.
import { gapAt } from "../theater-pauses/pauses.js";
import { clock, el, waveOf } from "../theater-pauses/timeline.js";
import { clampView, glide, limitsOf, pinch, showBoth, ticks, wholeView } from "./view.js";

/** A lane and the space below it, px; the style sheet has the same. */
const ROW_PX = 55;
const RULER_PX = 44;
/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** On something that can be pulled it is known sooner. */
const PULL_PX = 4;
/** What a finger is felt over, px: half of a target of 44. */
const REACH_PX = 22;
/** A grip or a handle is drawn this far beside the edge of its block, px. */
const BESIDE_PX = 13;
/** Two targets in a lane need this much between them, px. */
const LEAST_GAP_PX = 30;
/** Where a second is narrower than this, px, one finger only looks around: a
 *  tremble would move a speech by a tenth of a second. */
const EDIT_PX = 12;
/** A held block is lifted after this long, ms. */
const HOLD_MS = 330;
/** The natural pause is felt this near, px, and never over more seconds. */
const DRAW_PX = 9;
const DRAW_S = 0.12;
/** A finger this near to the edge pushes the lanes on, px and px/s. */
const EDGE_PX = 30;
const PUSH_PX_S = 150;
/** Slower than this a slide is over, px/s. */
const STILL_PX_S = 18;
const MOVE_S = 0.28;
/** While it plays, the head goes this far, then the lanes go along. */
const FOLLOW = 0.6;
/** A narrower block has no room for words, px. */
const NARROW_PX = 26;
/** The window of the overview is never drawn narrower, px. */
const WINDOW_PX = 36;

const SPEAKER =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="body" d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path class="on" d="M15 9a4.2 4.2 0 0 1 0 6M17.6 6.4a8 8 0 0 1 0 11.2"/><path class="off" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>';

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (u) => 1 - (1 - u) ** 3;

/** A block with its words and its wave. The wave is that of all that was
 *  recorded: `size` slides it, so that a crop uncovers it. */
export function createBlock(words, wave) {
  const recorded = el("span", "recorded", waveOf(wave));
  const block = el("div", "block", recorded, el("span", "words", words));
  return {
    block,
    size({ len, cutA = 0, cutB = 0 }, perS) {
      block.style.width = `${Math.max(2, len * perS)}px`;
      block.classList.toggle("narrow", len * perS < NARROW_PX);
      recorded.style.left = `${-cutA * perS}px`;
      recorded.style.width = `${(cutA + len + cutB) * perS}px`;
    },
  };
}

/**
 * @param {HTMLElement} root
 * @param {{ isPinned: boolean, hasOverview: boolean, movesAtOnce: boolean, opensGaps: boolean }} how
 *   `isPinned`: the head stands still in the middle. `movesAtOnce`: a finger
 *   that slides on a block moves it; otherwise it has to be picked or held.
 * @param {object} on what the page is asked for; see `main.js`
 */
export function createLanes(root, how, on) {
  const time = el("output", "clock");
  const names = el("div", "tl-names", time);
  const ruler = document.createElement("canvas");
  ruler.className = "ruler";
  ruler.setAttribute("aria-hidden", "true");
  const band = el("div", "band");
  const ghost = el("div", "ghost");
  const sheet = el("div", "tl-sheet", band, ghost);
  const head = el("i", "tl-head");
  const badge = el("output", "badge");
  const area = el("div", "tl-area", ruler, sheet, head, badge);
  const map = el("div", "overview");
  const mapRows = el("div", "rows");
  const mapWindow = el("div", "window", el("i"), el("i"));
  const mapHead = el("i", "map-head");
  map.append(mapRows, mapWindow);
  if (how.hasOverview) root.append(map);
  root.append(names, area);
  root.classList.toggle("pinned", how.isPinned);

  let model = null;
  let parts = [];
  let view = { start: 0, perS: 30 };
  let wide = 1;
  let t = 0;
  /** What was drawn last; nothing is drawn twice. */
  let drawn = "";
  /** The view before "Whole play". */
  let before = null;
  let follows = true;
  /** px/s after a finger let go. */
  let slides = 0;
  /** `{ from, to, u }` while the view goes somewhere by itself. */
  let moves = null;
  /** Seconds that the lanes are still behind a head that jumped. */
  let lag = 0;
  let finger = null;

  const room = () => ({ totalS: Math.max(model.totalS, finger?.totalS ?? 0), wide, isPinned: how.isPinned });
  const middle = () => view.start + wide / 2 / view.perS;
  const timeAt = (x) => Math.min(model.totalS, Math.max(0, view.start + x / view.perS));
  const xIn = (e) => e.clientX - area.getBoundingClientRect().left;

  // ---- what is where ----

  /** What a finger at `x`, `y` means. */
  function targetAt(x, y) {
    const lane = Math.floor((y - RULER_PX) / ROW_PX);
    const one = model.lanes[lane];
    if (!one) return { kind: "ruler" };
    const { picked } = model;
    const at = (s) => (s - view.start) * view.perS;
    const near = [];
    let on = null;
    one.speeches.forEach((s, index) => {
      const [a, b] = [at(s.at), at(s.at + s.len)];
      if (x >= a && x <= b) on = { kind: "block", lane, index };
      if (picked?.lane === lane && picked.index === index) {
        near.push({ kind: "start", lane, index, off: Math.abs(x - a + BESIDE_PX) }, { kind: "end", lane, index, off: Math.abs(x - b - BESIDE_PX) });
      } else if (hasGrip(one, index)) near.push({ kind: "grip", lane, index, off: Math.abs(x - a + BESIDE_PX) });
    });
    const best = near.filter(({ off }) => off <= REACH_PX).sort((a, b) => a.off - b.off)[0];
    // A short block would else be hidden behind the two targets beside it.
    if (best && on?.index !== undefined && best.off > BESIDE_PX) return on;
    return best ?? on ?? { kind: "gap", lane };
  }
  function hasGrip(lane, index) {
    const { at, to } = gapAt(lane, index);
    return view.perS >= EDIT_PX && (to - at) * view.perS >= LEAST_GAP_PX;
  }
  /** Whether a finger that slides on it changes the play. */
  const isPulled = ({ kind, lane, index }) =>
    ["grip", "start", "end"].includes(kind) ||
    (kind === "block" && view.perS >= EDIT_PX && (how.movesAtOnce || (model.picked?.lane === lane && model.picked.index === index)));

  // ---- fingers ----

  function grab(x) {
    clearTimeout(finger.hold);
    const { kind, lane, index } = finger.target;
    Object.assign(finger, { mode: "edit", x0: x, start0: view.start, x, totalS: model.totalS });
    on.grab({ lane, index, ...(kind === "start" || kind === "end" ? { end: kind } : {}) });
  }
  function pullOn() {
    const by = (finger.x - finger.x0) / view.perS + view.start - finger.start0;
    on.edit(by, Math.min(DRAW_S, DRAW_PX / view.perS));
  }
  /** Lets the lanes be moved by hand. */
  function look(next) {
    view = clampView(next, room());
    follows = false;
    before = null;
    if (how.isPinned) on.scrub(Math.min(model.totalS, Math.max(0, middle())));
  }
  const two = () => {
    const [a, b] = [...finger.xs.values()];
    return { x: (a + b) / 2, apart: Math.abs(a - b) };
  };

  function down(e) {
    if (!model || (e.pointerType === "mouse" && e.button !== 0)) return;
    const x = xIn(e);
    if (finger) {
      // A second finger zooms, unless the first one is changing something.
      if (finger.mode === "edit" || finger.xs.size > 1) return;
      clearTimeout(finger.hold);
      area.setPointerCapture(e.pointerId);
      finger.xs.set(e.pointerId, x);
      Object.assign(finger, { mode: "pinch", was: two(), view0: view });
      return;
    }
    e.preventDefault();
    area.setPointerCapture(e.pointerId);
    const isCatch = slides !== 0;
    [slides, moves, lag] = [0, null, 0];
    const target = targetAt(x, e.clientY - area.getBoundingClientRect().top);
    finger = { xs: new Map([[e.pointerId, x]]), mode: "wait", target, x0: x, x, view0: view, path: [], isCatch };
    on.down(how.isPinned || isPulled(target));
    if (target.kind === "block" && view.perS >= EDIT_PX && !isPulled(target)) {
      finger.hold = setTimeout(() => {
        navigator.vibrate?.(15);
        grab(finger.x);
      }, HOLD_MS);
    }
  }
  function move(e) {
    if (!finger?.xs.has(e.pointerId)) return;
    const x = xIn(e);
    finger.xs.set(e.pointerId, x);
    if (finger.mode === "pinch") return look(pinch(finger.view0, finger.was, two(), room()));
    finger.x = x;
    if (finger.mode === "wait") {
      const isPull = isPulled(finger.target);
      if (Math.abs(x - finger.x0) < (isPull ? PULL_PX : TAP_PX)) return;
      clearTimeout(finger.hold);
      if (isPull) return grab(x);
      Object.assign(finger, { mode: finger.target.kind === "ruler" && !how.isPinned ? "head" : "pan", x0: x, view0: view });
    }
    if (finger.mode === "edit") return pullOn();
    if (finger.mode === "head") return on.scrub(timeAt(x));
    finger.path.push({ x, at: e.timeStamp });
    finger.path = finger.path.filter(({ at }) => e.timeStamp - at < 90);
    look({ start: finger.view0.start - (x - finger.x0) / view.perS, perS: view.perS });
  }
  function up(e, isDone) {
    if (!finger?.xs.has(e.pointerId)) return;
    const { mode, target, xs, path, isCatch } = finger;
    clearTimeout(finger.hold);
    if (mode === "pinch") {
      xs.delete(e.pointerId);
      // The one that stays goes on moving the lanes.
      const [x] = xs.values();
      Object.assign(finger, { mode: "pan", x0: x, x, view0: view, path: [] });
      return;
    }
    finger = null;
    if (mode === "edit") return isDone ? on.drop() : on.letBe();
    if (mode === "wait" && isDone && !isCatch) return tap(target, timeAt(xIn(e)));
    if (mode === "pan" && isDone && path.length > 1) {
      const [first, last] = [path[0], path.at(-1)];
      if (e.timeStamp - last.at < 60 && last.at > first.at) slides = (-1000 * (last.x - first.x)) / (last.at - first.at);
      if (Math.abs(slides) < 60 || reduced.matches) slides = 0;
    }
    if (!slides) on.rest();
  }
  function tap(target, s) {
    if (target.kind === "gap" && how.opensGaps) return on.openGap(target.lane, s);
    if (target.kind === "grip") return on.listen({ lane: target.lane, index: target.index });
    if (target.kind === "start" || target.kind === "end") return on.listen({ lane: target.lane, index: target.index, end: target.kind });
    on.tap(s, target.kind === "block" ? { lane: target.lane, index: target.index } : null);
  }
  area.addEventListener("pointerdown", down);
  area.addEventListener("pointermove", move);
  area.addEventListener("pointerup", (e) => up(e, true));
  area.addEventListener("pointercancel", (e) => up(e, false));
  area.addEventListener("contextmenu", (e) => e.preventDefault());
  area.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (!model || finger) return;
      const x = xIn(e);
      [slides, moves] = [0, null];
      on.down(how.isPinned);
      if (e.ctrlKey) look(pinch(view, { x, apart: 100 }, { x, apart: 100 * Math.exp(-e.deltaY / 200) }, room()));
      else look({ start: view.start + (e.deltaX + e.deltaY) / view.perS, perS: view.perS });
      on.rest();
    },
    { passive: false },
  );

  // ---- the overview: its window is what the lanes show ----

  let onMap = null;
  const mapBox = () => mapRows.getBoundingClientRect();
  const mapSpan = () => room().totalS;
  /** The window as it is drawn, px from the left end of the rows. */
  function windowPx() {
    const w = mapRows.clientWidth;
    const a = (view.start / mapSpan()) * w;
    const b = Math.min(w, a + ((wide / view.perS) * w) / mapSpan());
    const less = Math.max(0, WINDOW_PX - (b - a)) / 2;
    return { a: a - less, b: b + less };
  }
  map.addEventListener("pointerdown", (e) => {
    if (!model || onMap || finger) return;
    map.setPointerCapture(e.pointerId);
    [slides, moves] = [0, null];
    const x = e.clientX - mapBox().left;
    const { a, b } = windowPx();
    const inner = Math.min(12, (b - a) / 6);
    let mode = "window";
    if (x < a + inner && x > a - 34) mode = "left";
    else if (x > b - inner && x < b + 34) mode = "right";
    else if (x < a || x > b) mode = "away";
    onMap = { id: e.pointerId, mode, x0: x, view0: view, isTap: true };
  });
  map.addEventListener("pointermove", (e) => {
    if (onMap?.id !== e.pointerId) return;
    const x = e.clientX - mapBox().left;
    if (onMap.isTap && Math.abs(x - onMap.x0) < PULL_PX) return;
    onMap.isTap = false;
    const perPx = mapSpan() / mapRows.clientWidth;
    const { start, perS } = onMap.view0;
    const end = start + wide / perS;
    const by = (x - onMap.x0) * perPx;
    const least = wide / limitsOf(room()).most;
    if (onMap.mode === "left") {
      const from = Math.max(0, Math.min(end - least, start + by));
      look({ start: from, perS: wide / (end - from) });
    } else if (onMap.mode === "right") look({ start, perS: wide / Math.max(least, end - start + by) });
    else if (onMap.mode === "window") look({ start: start + by, perS });
    else look({ start: x * perPx - (end - start) / 2, perS });
  });
  for (const type of ["pointerup", "pointercancel"]) {
    map.addEventListener(type, (e) => {
      if (onMap?.id !== e.pointerId) return;
      const { isTap, x0 } = onMap;
      onMap = null;
      if (type === "pointerup" && isTap) on.tap(Math.min(model.totalS, Math.max(0, (x0 / mapRows.clientWidth) * mapSpan())), null);
    });
  }

  // ---- drawing ----

  /** Another play: its lanes and blocks are made anew. */
  function open({ whos, words, waves, lanes }) {
    names.replaceChildren(time);
    band.remove();
    const rows = lanes.map(({ speeches }, l) => {
      const mute = el("button", "tl-mute");
      mute.innerHTML = SPEAKER;
      mute.append(el("span", "", whos[l].name));
      mute.setAttribute("aria-label", `Mute ${whos[l].name}`);
      mute.addEventListener("click", () => on.mute(l));
      names.append(mute);
      const row = el("div", "tl-lane");
      const mapRow = el("div", "row");
      for (const node of [mute, row, mapRow]) node.style.setProperty("--colour", `var(--lane-${l + 1})`);
      const blocks = speeches.map((_, i) => {
        const made = createBlock(words[l][i], waves[l][i]);
        const grip = el("i", "tl-grip");
        const mark = el("i");
        made.block.tabIndex = 0;
        made.block.setAttribute("role", "slider");
        made.block.setAttribute("aria-label", `${whos[l].name}: ${words[l][i]}. Pause before it`);
        made.block.addEventListener("keydown", (e) => {
          const by = { ArrowLeft: -0.1, ArrowRight: 0.1, PageDown: -1, PageUp: 1 }[e.key];
          if (!by || finger) return;
          e.preventDefault();
          on.nudge({ lane: l, index: i }, by);
        });
        row.append(grip, made.block);
        mapRow.append(mark);
        return { ...made, grip, mark };
      });
      return { row, mapRow, mute, blocks };
    });
    parts = rows;
    sheet.replaceChildren(band, ghost, ...rows.map(({ row }) => row));
    mapRows.replaceChildren(...rows.map(({ mapRow }) => mapRow), mapHead);
    drawn = "";
  }

  const place = (node, from, to) => {
    node.style.left = `${from * view.perS}px`;
    node.style.width = `${Math.max(0, (to - from) * view.perS)}px`;
  };

  function drawParts() {
    const { lanes, picked, held, spot, pause, muted } = model;
    root.classList.toggle("pulls", Boolean(held?.moved));
    parts.forEach(({ row, mapRow, mute, blocks }, l) => {
      row.classList.toggle("muted", muted.has(l));
      mapRow.classList.toggle("muted", muted.has(l));
      mute.setAttribute("aria-pressed", String(muted.has(l)));
      blocks.forEach(({ block, grip, mark, size }, i) => {
        const s = lanes[l].speeches[i];
        const isPicked = picked?.lane === l && picked.index === i;
        const isSpot = spot?.lane === l && spot.index === i && !spot.end;
        block.style.left = `${s.at * view.perS}px`;
        size(s, view.perS);
        block.classList.toggle("moves", Boolean(held?.moved) && i >= held.moved[l]);
        block.classList.toggle("picked", isPicked);
        block.classList.toggle("stops", held?.stoppedBy === l && held.moved?.[l] === i);
        grip.hidden = isPicked || !hasGrip(lanes[l], i);
        grip.style.left = `${s.at * view.perS - BESIDE_PX}px`;
        grip.classList.toggle("now", isSpot);
        mark.style.left = `${(100 * s.at) / mapSpan()}%`;
        mark.style.width = `${(100 * s.len) / mapSpan()}%`;
      });
    });
    const isCrop = Boolean(held?.end);
    ghost.hidden = !isCrop;
    if (isCrop) {
      const { at, len, cutA = 0, cutB = 0 } = lanes[held.lane].speeches[held.index];
      ghost.style.setProperty("--colour", `var(--lane-${held.lane + 1})`);
      ghost.style.top = `${held.lane * ROW_PX}px`;
      place(ghost, at - cutA, at + len + cutB);
      if (!ghost.firstChild) ghost.append(parts[held.lane].blocks[held.index].block.firstChild.firstChild.cloneNode(true));
    } else ghost.replaceChildren();
    band.hidden = !pause;
    if (pause) {
      place(band, Math.min(pause.from, pause.to), Math.max(pause.from, pause.to));
      band.classList.toggle("overlaps", pause.pauseS < 0);
      band.classList.toggle("held", Boolean(held) && !isCrop);
    }
    badge.hidden = !held;
    if (held) {
      badge.textContent = held.label;
      badge.classList.toggle("natural", held.isNatural);
      badge.classList.toggle("stopped", held.isStopped);
    }
  }

  function drawRuler() {
    const dpr = Math.min(3, devicePixelRatio || 1);
    if (ruler.width !== Math.round(wide * dpr)) [ruler.width, ruler.height] = [Math.round(wide * dpr), RULER_PX * dpr];
    const c = ruler.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, wide, RULER_PX);
    c.font = `12px ${getComputedStyle(root).fontFamily}`;
    c.fillStyle = "#b4b8c6";
    c.textAlign = "center";
    const { stepS, minorS } = ticks(view.perS);
    const many = Math.round(stepS / minorS);
    const last = Math.min(model.totalS, view.start + wide / view.perS);
    for (let n = Math.max(0, Math.ceil(view.start / minorS)); n * minorS <= last + 1e-6; n++) {
      const s = n * minorS;
      const x = (s - view.start) * view.perS;
      const isBig = n % many === 0;
      c.fillRect(x - 0.5, RULER_PX - (isBig ? 9 : 5), 1, isBig ? 7 : 3);
      if (isBig) c.fillText(stepS < 1 ? `${clock(s + 1e-6)}.${Math.round(s * 10) % 10}` : clock(s + 1e-6), Math.max(12, x), RULER_PX - 14);
    }
  }

  function draw(isPlaying) {
    const key = [view.start, view.perS, wide, model.n].join();
    if (key !== drawn) {
      drawn = key;
      sheet.style.translate = `${(-view.start * view.perS).toFixed(2)}px 0`;
      drawParts();
      drawRuler();
      if (how.hasOverview) {
        const { a, b } = windowPx();
        mapWindow.style.translate = `${a.toFixed(1)}px 0`;
        mapWindow.style.width = `${(b - a).toFixed(1)}px`;
      }
      if (model.held) {
        const { from, to } = model.held.at;
        const w = badge.offsetWidth / 2 + 2;
        const x = ((from + to) / 2 - view.start) * view.perS;
        badge.style.translate = `calc(${Math.min(wide - w, Math.max(w, x)).toFixed(1)}px - 50%) 0`;
      }
    }
    head.style.translate = `${how.isPinned ? wide / 2 : (t - view.start) * view.perS}px 0`;
    head.classList.toggle("plays", isPlaying);
    mapHead.style.left = `${(100 * Math.min(t, mapSpan())) / mapSpan()}%`;
    const shown = `${clock(t)}.${Math.floor((t * 10) % 10)}`;
    if (time.textContent !== shown) time.textContent = shown;
  }

  /** Goes to `next` softly. */
  function goTo(next) {
    slides = 0;
    if (reduced.matches) view = next;
    else moves = { from: view, to: next, u: 0 };
  }
  const resize = () => {
    const now = area.clientWidth || 1;
    const seen = wide / view.perS;
    const isFirst = wide === 1;
    wide = now;
    // About 10 s are a good size to begin with.
    view = { start: view.start, perS: isFirst ? now / 10 : now / seen };
    if (model) view = clampView(view, room());
  };
  const watch = new ResizeObserver(resize);
  watch.observe(area);

  return {
    open,
    /** @param {object} next `lanes`, `totalS`, `picked`, `held`, `spot`, `pause`, `muted` */
    render(next) {
      model = { ...next, n: (model?.n ?? 0) + 1 };
    },
    /** From here on the lanes go along with the head. */
    follow: () => (follows = true),
    /** The head has jumped to where a gap is heard from `from` until `to`:
     *  both stay in sight, and the lanes do not run after the head. */
    showGap({ from, to }) {
      follows = false;
      slides = 0;
      if (how.isPinned) lag = reduced.matches ? 0 : middle() - from;
      else goTo(showBoth(view, from, to, room()));
    },
    /** Everything, or back to what was seen before. */
    toggleWhole() {
      const isBack = before !== null;
      const next = isBack ? before : wholeView(view, room());
      const kept = isBack ? null : view;
      follows = false;
      goTo(clampView(next, room()));
      before = kept;
    },
    isWhole: () => before !== null,
    /** Every frame. */
    frame(now, isPlaying, dt) {
      if (!model || wide <= 1) return;
      const jumped = now - t;
      t = now;
      if (moves) {
        moves.u = Math.min(1, moves.u + dt / MOVE_S);
        const k = ease(moves.u);
        const { from, to } = moves;
        const mix = (a, b) => a + (b - a) * k;
        const start = mix(from.start, to.start);
        const end = mix(from.start + wide / from.perS, to.start + wide / to.perS);
        view = { start, perS: wide / (end - start) };
        if (moves.u === 1) [view, moves] = [to, null];
      }
      if (slides) {
        const { way, speed } = glide(slides, dt);
        const was = view.start;
        look({ start: view.start + way / view.perS, perS: view.perS });
        slides = Math.abs(speed) < STILL_PX_S || view.start === was ? 0 : speed;
        t = how.isPinned ? middle() : t;
        if (!slides) on.rest();
      } else if (finger?.mode === "edit") {
        const push = finger.x > wide - EDGE_PX ? 1 : finger.x < EDGE_PX ? -1 : 0;
        // Only a finger that has gone there on its own way pushes.
        if (push && push * (finger.x - finger.x0) > TAP_PX) {
          const was = view.start;
          view = clampView({ start: view.start + (push * PUSH_PX_S * dt) / view.perS, perS: view.perS }, room());
          if (view.start !== was) pullOn();
        }
      } else if (how.isPinned) {
        if (!finger) {
          lag *= Math.exp(-dt / 0.08);
          if (Math.abs(lag * view.perS) < 0.5) lag = 0;
          view = { start: t - wide / 2 / view.perS + lag, perS: view.perS };
        }
      } else if (isPlaying && follows && !finger && !onMap && !moves) {
        const x = (t - view.start) * view.perS;
        if (x < 0 || x > wide) goTo(clampView({ start: t - (0.2 * wide) / view.perS, perS: view.perS }, room()));
        else if (x > FOLLOW * wide && jumped > 0) view = clampView({ start: t - (FOLLOW * wide) / view.perS, perS: view.perS }, room());
      }
      draw(isPlaying);
    },
    destroy() {
      watch.disconnect();
      clearTimeout(finger?.hold);
      root.replaceChildren();
    },
  };
}
