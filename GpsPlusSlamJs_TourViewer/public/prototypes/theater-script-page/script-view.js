// The text while a take is made, as a page of a script: all lines one below the
// other, and the page moves so that the line at hand stands at one height.
import { lightWords } from "../theater-prompter/prompter-view.js";
import { $, make, nameOf } from "../theater-prompter/words.js";
import { laneOf } from "../theater-record-with-text/strip.js";
import { lengthOf, roleOf } from "../theater-record-with-text/turns.js";
import { FOLLOWING, GLIDE_S, follow, isFree, lineAt } from "./follow.js";
import { LINES, TITLE } from "./play.js";
import { piecesOf } from "./script-text.js";

/** The page is where it was put, give or take the browser's rounding, px. */
const SAME_PX = 2;
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");
const seconds = () => performance.now() / 1000;
const softly = (part) => part * part * (3 - 2 * part);

/** A line as printed: the name, the words, and notes in brackets. */
function lineNode({ index, who, script }, isOwn) {
  const words = piecesOf(script).flatMap(({ text, isNote, isTimed }) => [
    make(isTimed ? "i" : "em", { textContent: text, className: isNote ? "note" : "" }),
    " ",
  ]);
  const node = make(
    "div",
    { className: isOwn ? "speech mine" : "speech" },
    make("b", { textContent: `${nameOf(who)}. ` }),
    make("span", { className: "words" }, ...words),
  );
  node.dataset.index = index;
  node.style.setProperty("--colour", laneOf(who));
  return node;
}

/** @param {{ onBack(index: number): void }} on */
export function createScriptView({ onBack }) {
  const page = $("#script");
  let nodes = null;
  let shown = null;
  let hand = FOLLOWING;
  /** Where the page was put last, and the way it is on. */
  let putPx = 0;
  let glide = null;

  const put = (px) => {
    page.scrollTop = px;
    putPx = page.scrollTop;
  };
  /** Where the page has to be so that this line stands at the reading height. */
  const placeOf = (index) => {
    const px = nodes[index].offsetTop - parseFloat(getComputedStyle(page).scrollPaddingTop);
    return Math.max(0, Math.min(page.scrollHeight - page.clientHeight, px));
  };

  function step() {
    if (!glide) return;
    const part = Math.min(1, (seconds() - glide.startS) / GLIDE_S);
    put(glide.fromPx + (glide.toPx - glide.fromPx) * softly(part));
    if (part < 1) requestAnimationFrame(step);
    else glide = null;
  }
  function goTo(index) {
    const toPx = placeOf(index);
    if (Math.abs((glide?.toPx ?? page.scrollTop) - toPx) < SAME_PX) return;
    if (isCalm.matches) return put(toPx);
    const isUnderWay = glide !== null;
    glide = { fromPx: page.scrollTop, toPx, startS: seconds() };
    if (!isUnderWay) requestAnimationFrame(step);
  }

  const tell = (type) => {
    hand = follow(hand, { type, now: seconds() });
    if (isFree(hand, seconds())) glide = null;
  };
  // Not pointer events: those end as soon as the browser scrolls.
  page.addEventListener("touchstart", () => tell("touch"), { passive: true });
  for (const type of ["touchend", "touchcancel"]) page.addEventListener(type, () => tell("lift"), { passive: true });
  page.addEventListener("scroll", () => {
    if (!glide && Math.abs(page.scrollTop - putPx) > SAME_PX) tell("drift");
  });
  page.addEventListener("click", (e) => {
    const line = e.target.closest(".said.mine");
    if (line) onBack(Number(line.dataset.index));
  });
  page.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.target.click();
  });

  /** The own turn has come: the page is taken out of the finger's hand. */
  function takeBack() {
    tell("turn");
    // A browser ends its own scrolling only where there is nothing to scroll.
    page.style.overflow = "hidden";
    requestAnimationFrame(() => (page.style.overflow = ""));
  }

  function open(run) {
    nodes = LINES.map((line) => lineNode(line, line.who === run.who));
    page.replaceChildren(make("h2", { textContent: TITLE }), ...nodes);
    page.hidden = false;
    hand = FOLLOWING;
    glide = null;
    put(placeOf(run.at));
  }

  function mark(run) {
    for (const [index, node] of nodes.entries()) {
      const isSaid = index < run.at;
      const isNow = index === run.at;
      node.classList.toggle("said", isSaid);
      node.classList.toggle("now", isNow);
      if (isNow) node.setAttribute("aria-current", "true");
      else node.removeAttribute("aria-current");
      for (const word of isNow ? [] : node.querySelectorAll(".lit")) word.classList.remove("lit");
      const canGoBack = isSaid && node.classList.contains("mine");
      if (canGoBack) {
        Object.assign(node, { role: "button", tabIndex: 0, ariaLabel: `Say it again from here: ${LINES[index].text}` });
      } else for (const name of ["role", "tabindex", "aria-label"]) node.removeAttribute(name);
    }
    const line = LINES[run.at];
    $("#spoken").textContent = `${line.who === run.who ? "Your line" : nameOf(line.who)}: ${line.script}`;
  }

  return {
    draw({ run, now, isHeard }) {
      if (run?.phase !== "line") {
        page.hidden = true;
        shown = nodes = null;
        return;
      }
      if (!nodes) open(run);
      const line = run.lines[run.at];
      const isMine = roleOf(run, line) === "own";
      const key = `${run.at} ${run.beganS}`;
      if (key !== shown) {
        shown = key;
        mark(run);
        if (isMine && isFree(hand, seconds())) takeBack();
      }
      $(".rec .mic").classList.toggle("hears", isMine && isHeard);
      if (!isMine) lightWords(nodes[run.at], line.text, Math.max(0, now - run.beganS) / lengthOf(run, line));
      if (!isFree(hand, seconds())) goTo(lineAt(run, now));
    },
  };
}
