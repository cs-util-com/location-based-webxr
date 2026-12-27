// The strip at the bottom edge: one lane per character with the take, its
// pins and the play head. It says what a finger meant and decides nothing.
import { FIGURES, LENGTH_S, levelOf } from "./performance.js";
import { PIN_NEAR_S } from "./pins.js";

const TAP_PX = 8;
/** A tap this near to a pin's dot means the pin, px. */
const DOT_PX = 22;
/** Voice bars a second. */
const BARS_HZ = 4;

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === "button") node.type = "button";
  node.append(...children);
  return node;
}

const share = (t) => `${(100 * t) / LENGTH_S}%`;

/** The voice as bars and the pins' jumps as arcs, 100 units high. */
function drawing(who, jumps) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${LENGTH_S * 10} 100`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = (className, d) => {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("class", className);
    p.setAttribute("d", d);
    svg.append(p);
  };
  let bars = "";
  for (let i = 0; i < LENGTH_S * BARS_HZ; i++) {
    const t = (i + 0.5) / BARS_HZ;
    const level = Math.max(levelOf(who, t - 0.06), levelOf(who, t), levelOf(who, t + 0.06));
    if (level > 0) bars += `M${t * 10} ${92 - 38 * level}V92`;
  }
  path("voice", bars);
  for (const { from, to, hops } of jumps) {
    const step = ((to - from) * 10) / hops;
    let d = `M${from * 10} 50`;
    for (let i = 0; i < hops; i++) d += `q${step / 2} -80 ${step} 0`;
    path("jump", d);
  }
  return svg;
}

/**
 * @param {HTMLElement} root
 * @param {{ seek(t: number), hold(), select(who: string), goTo(who, pin) }} on
 *   `hold` is called when a finger takes the play head
 */
export function createStrip(root, on) {
  const whos = Object.keys(FIGURES);
  const tracks = {};
  const lanes = whos.map((who) => {
    const { name, colour } = FIGURES[who];
    const label = el("button", "name", name);
    label.setAttribute("aria-label", `Work on ${FIGURES[who].the}`);
    label.addEventListener("click", () => on.select(who));
    tracks[who] = el("div", "track");
    const lane = el("div", "lane", label, tracks[who]);
    lane.style.setProperty("--colour", colour);
    return lane;
  });
  const time = el("b");
  const head = el("div", "head", time, el("i"));
  head.tabIndex = 0;
  head.setAttribute("role", "slider");
  head.setAttribute("aria-label", "Moment in the scene");
  head.setAttribute("aria-valuemin", "0");
  head.setAttribute("aria-valuemax", String(LENGTH_S));
  const over = el("div", "over", head);
  root.append(...lanes, over);

  let model = null;
  const timeAt = (x) => {
    const box = over.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left) / box.width)) * LENGTH_S;
  };
  const reachS = (px) => (px / over.getBoundingClientRect().width) * LENGTH_S;
  /** The pin of `who` within `within` seconds of `t`, the nearest one. */
  const nearest = (who, t, within) =>
    model.lanes[who].pins
      .filter((pin) => Math.abs(pin.t - t) <= within)
      .sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];

  // A drag anywhere on the lanes takes the play head to the finger. It holds
  // on to the pins of the figure at hand, so a dot is easy to come back to.
  let press = null;
  root.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".name")) return;
    press = { x: e.clientX, isDrag: false };
    root.setPointerCapture(e.pointerId);
  });
  root.addEventListener("pointermove", (e) => {
    if (!press) return;
    if (!press.isDrag && Math.abs(e.clientX - press.x) < TAP_PX) return;
    if (!press.isDrag) on.hold();
    press.isDrag = true;
    const t = timeAt(e.clientX);
    on.seek(nearest(model.selected, t, Math.max(PIN_NEAR_S, reachS(TAP_PX)))?.t ?? t);
  });
  root.addEventListener("pointerup", (e) => {
    if (press && !press.isDrag) {
      const t = timeAt(e.clientX);
      const row = lanes.findIndex((lane) => e.clientY < lane.getBoundingClientRect().bottom);
      const who = whos[row < 0 ? whos.length - 1 : row];
      const pin = nearest(who, t, reachS(DOT_PX));
      on.hold();
      if (pin) on.goTo(who, pin);
      else {
        on.select(who);
        on.seek(t);
      }
    }
    press = null;
  });
  root.addEventListener("pointercancel", () => (press = null));
  head.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -0.1, ArrowRight: 0.1, PageDown: -1, PageUp: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    on.hold();
    on.seek(model.t + step);
  });

  return {
    /** `lanes[who]` is `{ pins, jumps, air }`; `active` the pin at the head. */
    render(next) {
      model = { ...model, ...next };
      whos.forEach((who, i) => {
        const { pins, jumps, air } = model.lanes[who];
        lanes[i].classList.toggle("now", who === model.selected);
        const block = el("div", "block", drawing(who, jumps));
        const stretches = air.map(({ from, to }) => {
          const mark = el("i", "air");
          mark.style.left = share(from);
          mark.style.width = share(Math.max(0.2, to - from));
          return mark;
        });
        const dots = pins.map((pin, n) => {
          const dot = el("button", `dot${pin.id === model.active?.id ? " active" : ""}`, String(n + 1));
          dot.style.left = share(pin.t);
          dot.setAttribute("aria-label", `Pin ${n + 1} of ${FIGURES[who].the}, at ${clock(pin.t)}`);
          // A finger's click was already read above; this one is a key's.
          dot.addEventListener("click", (e) => {
            if (e.detail === 0) on.goTo(who, pin);
          });
          return dot;
        });
        tracks[who].replaceChildren(block, ...stretches, ...dots);
      });
      root.classList.toggle("example", Boolean(model.isExample));
    },
    frame(t) {
      model.t = t;
      head.style.left = share(t);
      time.textContent = `${clock(t)}.${Math.floor((t * 10) % 10)}`;
      head.setAttribute("aria-valuenow", t.toFixed(1));
      head.setAttribute("aria-valuetext", clock(t));
    },
    /** Where the play head is on the screen, px from the left. */
    headX: () => head.getBoundingClientRect().left + 1,
  };
}
