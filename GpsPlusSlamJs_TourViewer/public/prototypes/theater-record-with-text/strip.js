// The strip at the bottom edge, with the looks of the theater page's own one:
// `thin` before a take, `line` while one is made, `open` behind it. It draws
// what it is given and says what a finger meant.
import { make } from "../theater-prompter/words.js";
import { drawWave } from "./levels.js";
import { FIGURES } from "./play.js";

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** A block is taken by a finger up to this far beside it, px. */
const NEAR_PX = 22;
/** The strip is never shorter than this, and never full to its end, seconds. */
const LEAST_S = 20;
const AIR = 1.04;
/** A wait needs so much room for its seconds, px. */
const WAIT_WORDS_PX = 30;

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const laneOf = (who) => `var(--lane-${who})`;

/** @param {{ onSeek(s: number): void, onPick(index: number): void, onPlay(): void, onToggle(): void }} on */
export function createStrip(root, on) {
  const area = make("div", { className: "lanes" });
  const play = make("button", { type: "button", onclick: () => on.onPlay() });
  const toggle = make("button", { type: "button", onclick: () => on.onToggle() });
  const headText = make("b");
  const head = make("div", { className: "head" }, headText);
  const over = make("div", { className: "over" }, head);
  root.replaceChildren(play, area, toggle);
  let shownS = LEAST_S;
  let model = null;

  const share = (s) => `${(100 * s) / shownS}%`;
  const place = (node, { atS, lengthS }) => Object.assign(node.style, { left: share(atS), width: share(lengthS) });
  const secondAt = (clientX) => {
    const { left, width } = over.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - left) / width)) * shownS;
  };

  let downX = null;
  let isDragged = false;
  area.addEventListener("pointerdown", (e) => {
    downX = e.clientX;
    isDragged = false;
    area.setPointerCapture(e.pointerId);
  });
  area.addEventListener("pointermove", (e) => {
    if (downX === null || (!isDragged && Math.abs(e.clientX - downX) < TAP_PX)) return;
    isDragged = true;
    on.onSeek(secondAt(e.clientX));
  });
  area.addEventListener("pointercancel", () => (downX = null));
  area.addEventListener("pointerup", (e) => {
    if (downX === null) return;
    downX = null;
    if (isDragged) return;
    // Several blocks may be narrower than a finger: the nearest one is meant.
    const own = [...area.querySelectorAll(".block.draft")].map((node) => {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      const isInLane = e.clientY > top - 5 && e.clientY < bottom + 5;
      return { node, farPx: isInLane ? Math.max(0, left - e.clientX, e.clientX - right) : Infinity };
    });
    const nearest = own.sort((a, b) => a.farPx - b.farPx)[0];
    if (model.look === "open" && nearest?.farPx <= NEAR_PX) on.onPick(Number(nearest.node.dataset.index));
    else on.onSeek(secondAt(e.clientX));
  });

  function blockOf(b) {
    const isOwn = b.role === "own";
    const looks = ["block", b.role, isOwn ? "draft" : "", b.index === model.picked ? "picked" : ""];
    const node = make(isOwn && model.look === "open" ? "button" : "div", {
      className: looks.filter(Boolean).join(" "),
    });
    node.dataset.index = b.index;
    if (node.tagName === "BUTTON") {
      node.ariaLabel = `Line ${b.index + 1} of the ${FIGURES[b.who].name}, ${b.lengthS.toFixed(1)} seconds: crop it`;
      // A finger is heard by the lanes; this is for a keyboard.
      node.addEventListener("click", (e) => e.detail === 0 && on.onPick(b.index));
    }
    place(node, b);
    if (model.look === "open" && b.sound) node.append(make("canvas"));
    return node;
  }

  return {
    /** @param {{ look: "thin"|"line"|"open", lanes: string[], now: string, blocks: object[], waits: object[],
     *   recorded: string, lengthS: number, picked: number|null, canPlay: boolean, canToggle: boolean }} next
     *   a block's `sound` is `{ buffer, fromS }` */
    render(next) {
      model = next;
      root.className = `strip ${model.look}`;
      shownS = Math.max(LEAST_S, model.lengthS * AIR);
      const rows = model.lanes.map((who) => {
        const track = make("div", { className: "track" }, ...model.blocks.filter((b) => b.who === who).map(blockOf));
        for (const w of who === model.recorded ? model.waits : []) {
          const node = make("div", { className: "wait", title: `Waits ${w.lengthS.toFixed(1)} s longer` });
          node.dataset.words = `+${w.lengthS.toFixed(0)} s`;
          place(node, w);
          track.append(node);
        }
        const name = make("span", { className: "name", textContent: FIGURES[who].name });
        const row = make("div", { className: who === model.now ? "lane now" : "lane" }, name, track);
        row.style.setProperty("--colour", laneOf(who));
        return row;
      });
      area.replaceChildren(make("div", {}, ...rows), over);
      play.style.visibility = model.canPlay ? "" : "hidden";
      toggle.style.visibility = model.canToggle ? "" : "hidden";
      toggle.textContent = model.look === "open" ? "\u2715" : "\u25B2";
      toggle.ariaLabel = model.look === "open" ? "Close the lanes" : "Open the lanes";
      // From here on it has a width.
      for (const node of area.querySelectorAll(".wait"))
        if (node.clientWidth >= WAIT_WORDS_PX && model.look === "open") node.textContent = node.dataset.words;
      for (const node of area.querySelectorAll(".block canvas")) {
        const b = model.blocks.find((one) => one.index === Number(node.parentNode.dataset.index));
        const { buffer, fromS } = b.sound;
        drawWave(node, buffer, { fromS, toS: fromS + b.lengthS, colour: "#10131c" });
      }
    },
    frame(headS, isPlaying) {
      head.style.left = share(Math.min(headS, shownS));
      if (headText.textContent !== clock(headS)) headText.textContent = clock(headS);
      const sign = isPlaying ? "\u275A\u275A" : "\u25B6";
      if (play.textContent === sign) return;
      play.textContent = sign;
      play.ariaLabel = isPlaying ? "Pause" : "Play the scene";
    },
  };
}
