// The figures on the stage at one moment of the play, and what each of them
// says over its head.
import { recordedAt } from "./pauses.js";
import { WHOS } from "./play-text.js";
import { el } from "./timeline.js";

/** What a figure says stays below the button at the top, px. */
const TOP_PX = 56;
/** So many letters fit over a figure in two lines. */
const MOST_LETTERS = 34;

/** What is said about now: of a long speech one or two short lines. */
function partOf(words, progress) {
  const parts = [""];
  const many = Math.ceil(words.length / MOST_LETTERS);
  for (const word of words.split(" ")) {
    const last = parts.at(-1);
    if (last.length >= words.length / many - 3) parts.push(word);
    else parts[parts.length - 1] = last ? `${last} ${word}` : word;
  }
  let letters = progress * parts.join("").length;
  return parts.find((part) => (letters -= part.length) < 0) ?? parts.at(-1);
}

/** What figure `i` is seen doing at `t`: its recording, and a breath. */
function figureAt({ doc, lanes, t }, i) {
  const { rec, still } = recordedAt(lanes[i], t);
  const at = doc.moves(doc.whos[i].who, rec);
  const breath = 0.012 * Math.sin((2 * Math.PI * t) / 4 + i);
  // One that comes to rest in a hop comes down first.
  return { ...at, rise: at.rise * (1 - still), pitch: at.pitch + breath * (0.4 + still), rec };
}

/** @param {HTMLElement} box the stage @param {HTMLElement} words what is said */
export function createCastView(box, words) {
  let stage = null;
  const bubbles = WHOS.map((_, i) => {
    const bubble = el("div", "bubble");
    bubble.style.setProperty("--colour", `var(--lane-${i + 1})`);
    bubble.hidden = true;
    words.append(bubble);
    return bubble;
  });

  function drawOne(now, i, dt) {
    const { doc, lanes, t, isLoud, hasWords } = now;
    const bubble = bubbles[i];
    if (!doc.whos[i]) {
      stage.show(i, null);
      bubble.hidden = true;
      return;
    }
    const at = figureAt(now, i);
    const { speeches } = lanes[i];
    const says = speeches.findIndex((s) => t >= s.at && t < s.at + s.len);
    const level = says < 0 || !isLoud ? 0 : (doc.levels[i][Math.floor(at.rec * 100)] ?? 0);
    stage.show(i, at, level, dt);
    let said = "";
    if (says >= 0 && hasWords) {
      const { at: from, len, cutA = 0, cutB = 0 } = speeches[says];
      said = partOf(doc.words[i][says], (t - from + cutA) / (len + cutA + cutB));
    }
    bubble.hidden = !said;
    if (!said) return;
    if (bubble.textContent !== said) bubble.textContent = said;
    const { x, y } = stage.topOf(i, at);
    const [w, h] = [bubble.offsetWidth / 2 + 6, bubble.offsetHeight];
    const left = Math.min(box.clientWidth - w, Math.max(w, x));
    bubble.style.translate = `calc(${left.toFixed(1)}px - 50%) ${Math.max(Math.min(TOP_PX, box.clientHeight / 5), y - h - 4).toFixed(1)}px`;
  }

  return {
    /** Loads the figures; until then, and without them, `draw` does nothing. */
    async open() {
      const { mountStage } = await import("./stage.js");
      const style = getComputedStyle(document.documentElement);
      stage = mountStage(
        box,
        WHOS,
        WHOS.map((_, i) => style.getPropertyValue(`--lane-${i + 1}`).trim()),
      );
    },
    /** @param {{ doc, lanes: object[], t: number, isLoud: boolean, hasWords: boolean }} now
     *   `isLoud`: the mouths move with the voices */
    draw(now, dt) {
      if (!stage) return;
      WHOS.forEach((_, i) => drawOne(now, i, dt));
      stage.draw();
    },
  };
}
