// The text while a take is made: two plates, the others' line and one's own.
// The one at hand is large, the other one says what comes next. Where they
// stand is a matter of the variant: a band at the top, or at the figures.
import { lightWords, wordNodes } from "../theater-prompter/prompter-view.js";
import { $, nameOf } from "../theater-prompter/words.js";
import { laneOf } from "./strip.js";
import { lengthOf, nextOf, nextOwn, roleOf, untilOwn } from "./turns.js";

/** So long before the own turn it is announced. */
export const SOON_S = 2;
/** The bubble stays below what is at the top edge, px. */
const TOP_PX = 52;
const EDGE_PX = 12;
const TAIL_PX = 22;

const pictureOf = (who) => new URL(`../theater-prompter/pictures/${who}.webp`, import.meta.url).href;
const setText = (node, text) => node.textContent !== text && (node.textContent = text);
const withoutPauses = (text) => text.replaceAll(/\s*\(pause[^)]*\)/g, " ...");

export function createTextView() {
  const other = $(".plate.other");
  const own = $(".plate.own");
  let shown = null;

  function fillOther(run, line, isNext) {
    const role = roleOf(run, line);
    other.classList.toggle("next", isNext);
    other.style.setProperty("--colour", laneOf(line.who));
    other.querySelector("img").src = pictureOf(line.who);
    setText(other.querySelector("b"), isNext ? `Then the ${nameOf(line.who)}` : nameOf(line.who));
    setText(
      other.querySelector("header span"),
      isNext ? "" : role === "silent" ? "Not recorded: read along" : "Speaks",
    );
    const words = other.querySelector(".words");
    if (isNext) words.textContent = withoutPauses(line.text);
    else words.replaceChildren(...wordNodes(line.text));
  }

  /** What is said of the own line while others speak. */
  function aheadOf(run) {
    const after = nextOf(run);
    return after.who === run.who ? "Then you" : `Then the ${nameOf(after.who)}, then you`;
  }

  function drawLine(run) {
    const line = run.lines[run.at];
    const isMine = roleOf(run, line) === "own";
    const ahead = isMine ? line : nextOwn(run);
    const them = isMine ? nextOf(run) : line;
    own.hidden = !ahead;
    other.hidden = !them;
    own.classList.toggle("next", !isMine);
    if (them) fillOther(run, them, isMine);
    if (ahead) {
      setText(own.querySelector("b"), isMine ? "Your line" : aheadOf(run));
      setText(own.querySelector("header span"), isMine && !them ? "The last line" : "");
      setText(own.querySelector(".words"), ahead.text);
    }
    setText($("#spoken"), isMine ? `Your line: ${line.text}` : `${nameOf(line.who)}: ${withoutPauses(line.text)}`);
  }

  return {
    /** @param {{ run: object, now: number, isHeard: boolean, headOf(who: string): { x, y } | null }} o
     *  `headOf`: where a figure's head is on the screen, null where it is not */
    draw({ run, now, isHeard, headOf }) {
      const isOn = run?.phase === "line";
      $("#text").hidden = !isOn;
      if (!isOn) {
        shown = null;
        return;
      }
      const key = `${run.at} ${run.said.length}`;
      if (key !== shown) {
        shown = key;
        drawLine(run);
      }
      const line = run.lines[run.at];
      const isMine = roleOf(run, line) === "own";
      own.querySelector(".mic").classList.toggle("hears", isMine && isHeard);
      const untilS = untilOwn(run, now);
      own.classList.toggle("soon", untilS !== null && untilS <= SOON_S);
      if (untilS !== null && untilS <= SOON_S) setText(own.querySelector("b"), "You are next");
      if (!isMine)
        lightWords(other.querySelector(".words"), line.text, Math.max(0, now - run.beganS) / lengthOf(run, line));
      if (document.body.dataset.v === "b" && !other.hidden) this.place(headOf((isMine ? nextOf(run) : line).who));
    },
    /** Puts the others' bubble above the head that speaks. */
    place(head) {
      const { offsetWidth: wide, offsetHeight: high } = other;
      const isSeen = head !== null && head.x > 0 && head.x < innerWidth && head.y > 0 && head.y < innerHeight;
      const x = head?.x ?? innerWidth / 2;
      const left = Math.max(EDGE_PX, Math.min(innerWidth - EDGE_PX - wide, x - wide / 2));
      // It never lies over the own line, which is lower.
      const lowest = (own.hidden ? innerHeight : own.offsetTop) - high - EDGE_PX;
      const top = Math.max(TOP_PX, Math.min(lowest, (isSeen ? head.y : 0) - high - TAIL_PX));
      other.classList.toggle("lost", !isSeen);
      other.style.setProperty("--left", `${left}px`);
      other.style.setProperty("--top", `${top}px`);
      other.style.setProperty("--tail", `${Math.max(18, Math.min(wide - 18, x - left)) - 3}px`);
    },
  };
}
