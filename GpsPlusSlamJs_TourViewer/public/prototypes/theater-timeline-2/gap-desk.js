// One gap, large: the voice before it and the one after it with their waves
// and words, and one slider for the pause between them.
import { el, seconds } from "../theater-pauses/timeline.js";
import { NATURAL_S } from "./edit.js";
import { createBlock } from "./lanes.js";

/** Where the voice before ends, as a part of the width. */
const ANCHOR = 0.36;
/** The slider goes at least this far, seconds, and so far beyond the pause. */
const FAR_S = 3;
const BEYOND_S = 0.5;
/** What is seen of the second voice at the longest pause, seconds. */
const AFTER_S = 0.7;
/** The natural pause is felt this near on the slider, px and seconds. */
const DRAW_PX = 9;
const DRAW_S = 0.12;

/**
 * @param {HTMLElement} root
 * @param {{ grab(): void, edit(by: number, radius: number): void, drop(): void,
 *   letBe(): void, nudge(by: number): void }} on
 */
export function createGapDesk(root, on) {
  const rows = [el("div", "desk-row"), el("div", "desk-row")];
  const band = el("div", "band");
  const picture = el("div", "desk-picture", band, ...rows);
  const natural = el("i", "natural-mark");
  const fill = el("i", "fill");
  const thumb = el("i", "thumb");
  const slider = el("div", "desk-slider", el("i", "groove"), fill, natural, thumb);
  slider.setAttribute("role", "slider");
  slider.setAttribute("aria-label", "Pause");
  slider.tabIndex = 0;
  root.append(picture, slider);

  /** `{ leastS, mostS }` of the slider, the same as long as a gap is open. */
  let range = null;
  /** What is drawn in the two rows: `{ name, made }`. */
  let blocks = [null, null];
  let held = null;
  let last = null;

  const wideS = () => (slider.clientWidth - 44) / (range.mostS - range.leastS);
  const xOf = (s) => 22 + (Math.min(range.mostS, Math.max(range.leastS, s)) - range.leastS) * wideS();

  slider.addEventListener("pointerdown", (e) => {
    if (held || (e.pointerType === "mouse" && e.button !== 0)) return;
    slider.setPointerCapture(e.pointerId);
    held = { id: e.pointerId, x: e.clientX };
    on.grab();
  });
  // It goes as far as the finger goes, from wherever it was touched: nothing
  // jumps, and the thumb does not have to be hit.
  slider.addEventListener("pointermove", (e) => {
    if (held?.id !== e.pointerId) return;
    const perS = wideS();
    on.edit((e.clientX - held.x) / perS, Math.min(DRAW_S, DRAW_PX / perS));
  });
  for (const [type, end] of [
    ["pointerup", () => on.drop()],
    ["pointercancel", () => on.letBe()],
  ]) {
    slider.addEventListener(type, (e) => {
      if (held?.id !== e.pointerId) return;
      held = null;
      end();
    });
  }
  slider.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1 }[e.key];
    if (!by || held) return;
    e.preventDefault();
    on.nudge(by);
  });

  /** The block of `spot` in row `i`; another voice can come to be the last. */
  function blockOf(spot, i) {
    const name = `${spot.lane}:${spot.index}`;
    if (blocks[i]?.name !== name) {
      const { doc } = last;
      const made = createBlock(doc.words[spot.lane][spot.index], doc.waves[spot.lane][spot.index]);
      rows[i].style.setProperty("--colour", `var(--lane-${spot.lane + 1})`);
      rows[i].replaceChildren(made.block, el("span", "who", doc.whos[spot.lane].name));
      blocks[i] = { name, made };
    }
    return blocks[i].made;
  }

  function draw() {
    const { lanes, gap, pause, isNatural, isStopped } = last;
    const wide = picture.clientWidth;
    const perS = ((1 - ANCHOR) * wide) / (range.mostS + AFTER_S);
    const anchor = ANCHOR * wide;
    const at = (s) => anchor + (s - pause.from) * perS;
    const spots = [pause.after === null ? null : { lane: pause.after, index: pause.index }, gap];
    spots.forEach((spot, i) => {
      rows[i].hidden = !spot;
      if (!spot) return;
      const { block, size } = blockOf(spot, i);
      const speech = lanes[spot.lane].speeches[spot.index];
      size(speech, perS);
      block.style.left = `${at(speech.at)}px`;
      // The words stay in sight, also when the block begins outside.
      block.style.setProperty("--in", `${Math.max(0, -at(speech.at))}px`);
    });
    const [a, b] = [at(Math.min(pause.from, pause.to)), at(Math.max(pause.from, pause.to))];
    band.style.left = `${a}px`;
    band.style.width = `${b - a}px`;
    band.classList.toggle("overlaps", pause.pauseS < 0);
    const x = xOf(pause.pauseS);
    const zero = xOf(0);
    thumb.style.translate = `${x}px 0`;
    thumb.classList.toggle("stopped", isStopped);
    thumb.classList.toggle("natural", isNatural);
    natural.style.translate = `${xOf(NATURAL_S)}px 0`;
    fill.style.left = `${Math.min(x, zero)}px`;
    fill.style.width = `${Math.abs(x - zero)}px`;
    slider.setAttribute("aria-valuemin", range.leastS.toFixed(1));
    slider.setAttribute("aria-valuemax", range.mostS.toFixed(1));
    slider.setAttribute("aria-valuenow", pause.pauseS.toFixed(1));
    slider.setAttribute("aria-valuetext", pause.pauseS < 0 ? `${seconds(-pause.pauseS)} at once` : seconds(pause.pauseS));
  }
  const watch = new ResizeObserver(() => last && picture.clientWidth && draw());
  watch.observe(picture);

  return {
    /** Another gap, now `pauseS` long. `leastS`: the shortest pause the rule allows there. */
    open(pauseS, leastS) {
      range = { leastS: Math.min(leastS, 0), mostS: Math.max(FAR_S, pauseS + BEYOND_S) };
      blocks = [null, null];
    },
    /** @param {object} next `doc`, `lanes`, `gap`, `pause`, `isNatural`, `isStopped` */
    render(next) {
      last = next;
      if (picture.clientWidth) draw();
    },
    destroy() {
      watch.disconnect();
      root.replaceChildren();
    },
  };
}
