/**
 * The page of the script while a take is acted with it: the text runs along by
 * itself, and the place under the thumb says when an own line is over.
 *
 * Sidecar: `script-page.ts.md`.
 */

import { elementIn, setText } from "./page-elements";
import { FOLLOWING, follow, isFree, lineAt } from "./script-follow";
import { hudOf, litOf } from "./script-hud";
import { piecesOf } from "./script-pace";
import type { ScriptLine } from "./play-script";
import { roleOf, type ScriptRun } from "./script-turns";
import type { TextTap } from "./take-maker";

/** How long the page takes to a new line, seconds. */
const GLIDE_S = 0.5;
/** The page is where it was put, give or take the browser's rounding, px. */
const SAME_PX = 2;

export interface ScriptPageView {
  readonly run: ScriptRun;
  /** The second of the recording; 0 while it is counted down. */
  readonly now: number;
  readonly isRunning: boolean;
  /** The microphone hears a voice. */
  readonly hears: boolean;
  /** How long the take is, and that it ends soon. */
  readonly time: string;
}

export interface ScriptPageAsks {
  readonly nameOf: (actorId: string) => string;
  readonly colourOf: (actorId: string) => string;
  readonly tap: (tap: TextTap) => void;
  readonly stop: () => void;
  /** Any clock that goes on, seconds. */
  readonly clockS: () => number;
  readonly isCalm: () => boolean;
}

interface ScriptPage {
  /** With every change and every frame; `null` hides it. */
  render(view: ScriptPageView | null): void;
}

const softly = (part: number): number => part * part * (3 - 2 * part);

/** The parts of the page are looked up in `box`. Throws when one is missing. */
export function createScriptPage(
  box: HTMLElement,
  asks: ScriptPageAsks,
): ScriptPage {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
    elementIn<T>(box, selector);
  const page = $(".play-text");
  const spoken = $(".spoken");
  const again = $<HTMLButtonElement>(".say-again");
  const taping = $(".taping");
  const thumb = $<HTMLButtonElement>(".thumb");
  const doc = box.ownerDocument;

  /** The text that is on the page, and a node for each line of it. */
  let text: readonly ScriptLine[] | null = null;
  let nodes: HTMLElement[] = [];
  let run: ScriptRun | null = null;
  let marked = "";
  let hand = FOLLOWING;
  /** Where the page was put last, and the way it is on. */
  let putPx = 0;
  let glide: { fromPx: number; toPx: number; startS: number } | null = null;

  function part(tag: string, className: string, words: string): HTMLElement {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = words;
    return node;
  }

  /** A line as it is printed: the name, how it is meant, and the words. */
  function lineNode(line: ScriptLine, isOwn: boolean): HTMLElement {
    const node = part("div", isOwn ? "verse mine" : "verse", "");
    const name = asks.nameOf(line.actorId);
    if (name !== "") node.append(part("b", "", `${name}.`), " ");
    if (line.note) node.append(part("em", "note", `(${line.note})`), " ");
    const words = part("span", "words", "");
    for (const { text: word, isNote } of piecesOf(line.text)) {
      words.append(part("i", isNote ? "note" : "", word), " ");
    }
    node.append(words);
    node.style.setProperty("--colour", asks.colourOf(line.actorId));
    return node;
  }

  function put(px: number): void {
    page.scrollTop = px;
    putPx = page.scrollTop;
  }
  /** What is seen above the line at hand. */
  const abovePx = (): number =>
    parseFloat(getComputedStyle(page).scrollPaddingTop) || 0;
  const highestPx = (): number => page.scrollHeight - page.clientHeight;
  /** Where the page has to be for this line to stand at the reading height. */
  function placeOf(index: number): number {
    const px = (nodes[index]?.offsetTop ?? 0) - abovePx();
    return Math.max(0, Math.min(highestPx(), px));
  }
  function goTo(index: number): void {
    const toPx = placeOf(index);
    if (Math.abs((glide?.toPx ?? page.scrollTop) - toPx) < SAME_PX) return;
    if (asks.isCalm()) put(toPx);
    else glide = { fromPx: page.scrollTop, toPx, startS: asks.clockS() };
  }
  /** One picture of the way it is on. */
  function glideOn(): void {
    if (glide === null) return;
    const { fromPx, toPx, startS } = glide;
    const done = Math.min(1, (asks.clockS() - startS) / GLIDE_S);
    put(fromPx + (toPx - fromPx) * softly(done));
    if (done === 1) glide = null;
  }

  function tell(type: Parameters<typeof follow>[1]): void {
    hand = follow(hand, type, asks.clockS());
    if (isFree(hand, asks.clockS())) glide = null;
  }
  // Not pointer events: those end as soon as the browser scrolls.
  const isPassive = { passive: true };
  page.addEventListener("touchstart", () => tell("touch"), isPassive);
  page.addEventListener("touchend", () => tell("lift"), isPassive);
  page.addEventListener("touchcancel", () => tell("lift"), isPassive);
  page.addEventListener("scroll", () => {
    if (glide === null && Math.abs(page.scrollTop - putPx) > SAME_PX) {
      tell("drift");
    }
  });

  /** The own line that was said and is tapped, or -1. */
  const saidAt = (target: EventTarget | null): number =>
    nodes.findIndex(
      (node) =>
        node.getAttribute("role") === "button" && node.contains(target as Node),
    );
  function backFrom(target: EventTarget | null): boolean {
    const backTo = saidAt(target);
    if (backTo >= 0) asks.tap({ backTo });
    return backTo >= 0;
  }
  page.addEventListener("click", (event) => backFrom(event.target));
  page.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (backFrom(event.target)) event.preventDefault();
  });

  // The line is over when the thumb comes down, and a thumb that slides while
  // somebody walks ends in no click. A keyboard gives only the click.
  const tapped = (): void => {
    const is = thumb.dataset["is"];
    if (is === "said" || is === "cut") asks.tap(is);
  };
  thumb.addEventListener("pointerdown", tapped);
  thumb.addEventListener("click", (event) => {
    if (event.detail === 0) tapped();
  });
  again.addEventListener("click", () => asks.tap("again"));
  $(".stop").addEventListener("click", () => asks.stop());

  function open(shown: ScriptRun): void {
    text = shown.lines;
    nodes = shown.lines.map((line) =>
      lineNode(line, line.actorId === shown.actorId),
    );
    page.replaceChildren(...nodes);
    marked = "";
    hand = FOLLOWING;
    glide = null;
    put(placeOf(shown.at));
  }

  function markLine(node: HTMLElement, index: number, at: number): void {
    const isSaid = index < at;
    node.classList.toggle("said", isSaid);
    node.classList.toggle("now", index === at);
    if (index === at) node.setAttribute("aria-current", "true");
    else node.removeAttribute("aria-current");
    if (isSaid && node.classList.contains("mine")) {
      const words = node.querySelector(".words")?.textContent.trim();
      node.setAttribute("role", "button");
      node.setAttribute("aria-label", `Say it again from here: ${words}`);
      node.tabIndex = 0;
    } else {
      for (const name of ["role", "aria-label", "tabindex"]) {
        node.removeAttribute(name);
      }
    }
  }

  function light(shown: ScriptRun, now: number): void {
    const lit = litOf(shown, now);
    const words = nodes[shown.at]?.querySelectorAll(".words i") ?? [];
    words.forEach((word, i) => word.classList.toggle("lit", i < lit));
  }

  /** Another line has begun, or this one again. */
  function turned(shown: ScriptRun): void {
    page.querySelectorAll(".lit").forEach((node) => {
      node.classList.remove("lit");
    });
    nodes.forEach((node, index) => markLine(node, index, shown.at));
    putPx = page.scrollTop;
    const isOwn = roleOf(shown, shown.at) === "own";
    if (!isOwn || !isFree(hand, asks.clockS())) return;
    // The page is taken out of the finger's hand. A browser ends its own
    // scrolling only where there is nothing to scroll.
    tell("turn");
    page.style.overflow = "hidden";
  }

  /** Whoever scrolls within an own line that is longer than the page reads on
   *  in it: it does not go back to its beginning. */
  function isReading(shown: ScriptRun): boolean {
    const node = nodes[shown.at];
    const isOwn = roleOf(shown, shown.at) === "own";
    if (!isOwn || !node || Math.abs(page.scrollTop - putPx) <= SAME_PX) {
      return false;
    }
    return node.offsetHeight > page.clientHeight - abovePx();
  }

  function drawHud(view: ScriptPageView): void {
    const hud = hudOf(view.run, view.now, asks.nameOf);
    setText(spoken, hud.spoken);
    again.disabled = !hud.canSayAgain;
    thumb.dataset["is"] = hud.thumb.is;
    thumb.setAttribute("aria-disabled", String(hud.thumb.is === "wait"));
    setText(elementIn(thumb, "b"), hud.thumb.words);
    setText(elementIn(thumb, "span"), hud.thumb.hint);
    setText(elementIn(taping, "span"), view.time);
    taping.toggleAttribute("data-hears", view.hears);
  }

  return {
    render(view) {
      box.hidden = view === null;
      if (view === null) {
        if (text !== null) page.replaceChildren();
        text = run = null;
        return;
      }
      box.toggleAttribute("data-running", view.isRunning);
      page.style.overflow = "";
      if (view.run.lines !== text) open(view.run);
      const { at, beganS } = view.run;
      if (`${at} ${beganS}` !== marked) {
        marked = `${at} ${beganS}`;
        turned(view.run);
      }
      if (view.run !== run || view.isRunning) light(view.run, view.now);
      run = view.run;
      if (view.isRunning) drawHud(view);
      if (!isFree(hand, asks.clockS()) && !isReading(view.run)) {
        goTo(lineAt(view.run, view.now));
      }
      glideOn();
    },
  };
}
