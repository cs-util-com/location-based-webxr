// The text over the room. It only draws: which line it is and how far it got
// comes in, taps go out.
import { countSounds, wordsOf } from "./pace.js";
import { COUNT_S, lengthOf, nextOwn, rateIn, roleOf, turnIn } from "./run.js";
import { $, WAY_WORDS, colourFor, counted, make, nameOf, pictureOf } from "./words.js";

const ROLE_WORDS = { silent: "not recorded yet, passes silently", cue: "asks" };
/** This long before the person's turn the sign says so. */
const SOON_S = 3;

/** The words of a line as elements, a written pause as three dots. */
export function wordNodes(text) {
  return wordsOf(text).flatMap((w) => [
    make("i", { textContent: w.isPause ? "\u00b7 \u00b7 \u00b7" : w.text, className: w.isPause ? "pause" : "" }),
    " ",
  ]);
}

/** Lights the first `part` (0 to 1) of the words, by their length. */
export function lightWords(box, text, part) {
  const words = wordsOf(text);
  const at = part * words.at(-1).toS;
  box.querySelectorAll("i").forEach((node, i) => node.classList.toggle("lit", words[i].fromS < at));
}

const say = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

export function createPrompterView() {
  const box = $("#prompter");
  const words = $("#now .words");
  let shown = "";

  function drawLine(run) {
    const line = run.lines[run.at];
    const role = roleOf(run, line);
    box.dataset.role = role;
    colourFor(box, line.who);
    colourFor($("#go"), run.who);
    colourFor($("#turn"), run.who);
    colourFor($("#after"), run.who);
    const face = $("#now .who img");
    face.hidden = line.who === "player";
    if (!face.hidden) face.src = pictureOf(line.who);
    say($("#now .who b"), role === "own" ? `You, the ${nameOf(line.who)}` : nameOf(line.who));
    say($("#now .who span"), ROLE_WORDS[role] ?? "");
    words.replaceChildren(...wordNodes(line.text));

    const before = run.lines[run.at - 1];
    const hasBefore = before?.part === line.part;
    $("#before").hidden = !hasBefore;
    if (hasBefore) {
      say($("#before span"), `${before.who === run.who ? "You" : nameOf(before.who)}: ${before.text}`);
      $("#before").setAttribute("aria-label", `Back one line: ${before.text}`);
    }
    const next = nextOwn(run);
    $("#after").hidden = !next;
    if (next) say($("#after .text"), next.text.replaceAll(/\s*\(pause[^)]*\)/g, " \u00b7 \u00b7 \u00b7"));
    // Without this the same animation would not start again.
    box.classList.remove("fresh");
    void box.offsetWidth;
    box.classList.add("fresh");
  }

  /** How much of the line at hand is said or due, 0 to 1. */
  function partOf(run, now, heard) {
    const line = run.lines[run.at];
    if (run.way === "tap") return 0;
    if (run.way === "pace") return Math.max(0, now - run.beganS) / lengthOf(run, line);
    return heard ? heard.saidS / heard.needS : 0;
  }

  function drawTurn(run, now) {
    const turn = turnIn(run, now);
    const own = nextOwn(run);
    const isOwn = roleOf(run, run.lines[run.at]) === "own";
    $("#turn").hidden = !turn;
    if (!own) return;
    if (!turn) return say($("#after b"), isOwn ? "Your line after that" : "Your next line");
    $("#turn i").style.transform = `scaleX(${Math.min(1, turn.seconds / 12)})`;
    const inS = Math.ceil(turn.seconds);
    say($("#after b"), turn.seconds <= SOON_S ? "Your turn is next" : `Your turn in ${inS} s, after ${counted(turn.lines, "line")}`);
  }

  return {
    /** @param {{ run, now: number, heard: {saidS, needS}|null, level: number, isStuck: boolean }} o */
    draw({ run, now, heard, level, isStuck }) {
      const isLine = run.phase === "line";
      const isCount = run.phase === "count";
      box.hidden = !(isLine || isCount);
      $("#go").hidden = !isLine;
      $("#stop").hidden = !(isLine || isCount);
      $("#count").hidden = !isCount;
      if (isCount) say($("#count"), String(Math.max(1, Math.min(3, Math.ceil(((run.beganS + COUNT_S - now) / COUNT_S) * 3)))));
      if (!isLine && !isCount) {
        shown = "";
        return;
      }
      const key = `${run.at} ${run.attempts.length} ${run.backs}`;
      if (key !== shown) {
        shown = key;
        drawLine(run);
      }
      drawTurn(run, now);
      const line = run.lines[run.at];
      const go = $("#go");
      const isOwn = roleOf(run, line) === "own";
      go.dataset.shows = isOwn ? run.way : "skip";
      if (!isOwn) return say($("#go span"), "Skip");
      if (!isLine) return;
      const part = Math.min(1, partOf(run, now, heard));
      lightWords(words, line.text, part);
      go.style.setProperty("--gone", part.toFixed(3));
      go.style.setProperty("--level", (0.4 + 0.6 * level).toFixed(2));
      say($("#go span"), run.way === "waits" && isStuck ? "Done? Tap to go on" : WAY_WORDS[run.way].hint);
    },
  };
}

/** What the ear waits for in `line`, seconds of speaking. */
export const needOf = (run, line, listenRate) => countSounds(line.text) / (listenRate ?? rateIn(run));
