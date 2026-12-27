// The strip at the bottom edge: draws lanes, blocks and the play head, and
// says what a finger meant. It decides nothing; main.js owns the flow.
import { sceneLength } from "../theater-flow-shared/fake-takes.js";
import { scaleFor, snap } from "./scene.js";

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * @param {HTMLElement} el
 * @param {{ seek(s: number), select(id: string), pick(character: string),
 *   toggle(), playPause() }} on what a finger can ask for
 */
export function createStrip(el, on) {
  let model = { look: "thin", lanes: [], blocks: [], live: null };
  let placed = [];
  let scale = 20;
  let head = null;
  let play = null;
  let down = null;
  let dragged = false;

  const button = (text, label, run) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", run);
    return b;
  };
  const div = (className, ...children) => {
    const d = document.createElement("div");
    d.className = className;
    d.append(...children);
    return d;
  };

  /** Draws `next`: `look` is thin, still (thin, not to be touched), open or
   *  line; a block is `{ take, look }`; `live` is the take being recorded. */
  function render(next) {
    model = next;
    const open = model.look === "open";
    el.className = `strip ${model.look}`;
    placed = [];
    const lanes = model.lanes.map(({ character, name, colour, used, now }) => {
      const track = div("track");
      for (const { take, look } of model.blocks.filter((b) => b.take.character === character)) {
        const text = `${name}, ${clock(take.startS)} to ${clock(take.startS + take.lengthS)}`;
        const block = button(open && take.lengthS >= 3 ? clock(take.lengthS) : "", text, () => on.select(take.id));
        block.className = `block ${look}`;
        if (!open) block.tabIndex = -1;
        placed.push({ block, take });
        track.append(block);
      }
      if (model.live?.character === character) {
        const block = div("block");
        placed.push({ block, take: null });
        track.append(block);
      }
      const label = button(name, `${used ? "Play" : "Add"} the ${name}`, () => on.pick(character));
      if (!open) label.tabIndex = -1;
      const lane = div(`lane${now ? " now" : ""}${used ? "" : " unused"}`, label, track);
      lane.style.setProperty("--colour", colour);
      return lane;
    });
    head = div("head", document.createElement("b"));
    const area = div("lanes", ...lanes, div("over", head));
    area.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX };
      dragged = false;
    });
    area.addEventListener("pointermove", (e) => {
      if (!down || (!dragged && Math.abs(e.clientX - down.x) < TAP_PX)) return;
      dragged = true;
      // From here on the finger moves the play head, whatever it is over,
      // and its end is no click on a block.
      area.setPointerCapture(e.pointerId);
      on.seek(timeAt(e.clientX));
    });
    area.addEventListener("click", (e) => {
      if (dragged || e.target.closest("button")) return;
      if (model.look === "thin" && model.canOpen) on.toggle();
      else on.seek(timeAt(e.clientX));
    });
    for (const end of ["pointerup", "pointercancel"]) area.addEventListener(end, () => (down = null));
    play = button("▶", "Play the scene", on.playPause);
    const toggle = button(open ? "✕" : "▲", open ? "Close the takes" : "Open the takes", on.toggle);
    play.disabled = toggle.disabled = model.look === "still";
    play.style.visibility = model.blocks.length ? "" : "hidden";
    toggle.style.visibility = model.canOpen ? "" : "hidden";
    el.replaceChildren(play, area, toggle);
  }

  function timeAt(clientX) {
    const over = head.parentElement.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (clientX - over.left) / over.width));
    return snap(
      model.blocks.map((b) => b.take),
      share * scale,
      (TAP_PX / over.width) * scale,
    );
  }

  /** Puts everything where it belongs at the scene's time `t`. */
  function frame(t, playing) {
    if (!head) return;
    const sign = playing ? "❚❚" : "▶";
    if (play.textContent !== sign) {
      play.textContent = sign;
      play.setAttribute("aria-label", playing ? "Pause" : "Play the scene");
    }
    const wanted = scaleFor(Math.max(t, sceneLength(model.blocks.map((b) => b.take))));
    // A strip that shrinks or grows under a dragging finger cannot be aimed.
    if (!down || !dragged) scale = wanted;
    const share = (s) => `${(100 * s) / scale}%`;
    for (const { block, take } of placed) {
      const { startS, lengthS } = take ?? {
        startS: model.live.startS,
        lengthS: t - model.live.startS,
      };
      block.style.left = share(startS);
      block.style.width = share(lengthS);
    }
    head.style.left = share(t);
    head.firstChild.textContent = clock(t);
  }
  return { render, frame };
}
