/**
 * The strip at the bottom edge: draws lanes, blocks and the play head, and
 * says what a finger meant. It decides nothing.
 *
 * Sidecar: `timeline-strip.ts.md`.
 */

import { SAME_MOMENT_S, type NewTake } from "../theater-document";
import { takeSecondAfter } from "./clip-time";
import { restAt } from "./rest-motion";
import { HIGH, soundShape } from "./sound-shape";
import { clock, endOf, sceneLengthS, snap, stripLengthS } from "./timeline";

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** Where lanes are high enough for a sound and a finger. */
const hasRoom = (look: StripModel["look"]): boolean =>
  look === "open" || look === "desk";
const NEAREST: ScrollIntoViewOptions = { block: "nearest" };
/** A shorter block has no room for words. */
const WORDS_FROM_S = 3;

/** A speaker; its waves are seen while it is on, the cross while it is not. */
const SPEAKER =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="body" d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path class="on" d="M15 9a4.2 4.2 0 0 1 0 6M17.6 6.4a8 8 0 0 1 0 11.2"/><path class="off" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>';

/** So many colours for lanes has the style sheet, `--theater-lane-1` and on. */
export const LANE_COLOURS = 6;

/** The colour of the lane in this place, 0-based, as a value for CSS. */
export const laneColour = (place: number): string =>
  `var(--theater-lane-${(place % LANE_COLOURS) + 1})`;

interface StripLane {
  readonly actorId: string;
  readonly name: string;
  /** Its place among all who are in the scene, seen or not, from 0. */
  readonly n: number;
  /** It has a take. */
  readonly isUsed: boolean;
  /** What a tap on its name does. */
  readonly tap: "add" | "play" | "select";
  /** It is the one who is played, or whose figure is at hand. */
  readonly isNow: boolean;
  /** Its voice is silent. */
  readonly isMuted: boolean;
}

interface StripBlock {
  readonly take: Pick<
    NewTake,
    "takeId" | "actorId" | "startS" | "lengthS" | "fromS" | "pauses"
  >;
  /** `draft`: waits for its decision. `fades`: the new take would replace
   *  it. */
  readonly look: "" | "draft" | "fades" | "picked";
  /** Its files are gone: it cannot be played. */
  readonly isMissing: boolean;
  /** Its recording was read: how loud it is can be asked for. */
  readonly hasSound: boolean;
}

/** A pin on its take. */
export interface StripDot {
  readonly actorId: string;
  /** The take it is seen on. */
  readonly takeId: string;
  /** Its number within its actor. */
  readonly n: number;
  readonly sceneS: number;
  /** Its figure is the one that can be changed now. */
  readonly isPicked: boolean;
}

export interface StripModel {
  /** `still`: thin and not to be touched. `line`: during a take. `desk`:
   *  below an open sheet, where every tap but on a mute button moves the play
   *  head. */
  readonly look: "thin" | "still" | "open" | "line" | "desk";
  readonly lanes: readonly StripLane[];
  readonly blocks: readonly StripBlock[];
  /** Seen while the takes are open. */
  readonly dots: readonly StripDot[];
  /** The take that is recorded: it grows with the play head. */
  readonly live: { readonly actorId: string; readonly startS: number } | null;
  /** Whether a tap opens or closes the takes. */
  readonly canOpen: boolean;
}

/** What a finger can ask for. */
interface StripAsks {
  /** `isHeld`: the finger is still on its way, and lifts later. */
  readonly seek: (s: number, isHeld?: boolean) => void;
  readonly select: (takeId: string) => void;
  readonly pick: (actorId: string) => void;
  readonly toggle: () => void;
  readonly playPause: () => void;
  readonly goTo: (dot: StripDot) => void;
  readonly mute: (actorId: string) => void;
}

/** How loud a take is at each second of it, 0 to 1. The same function each
 *  time it is asked for; `null` while nobody knows. */
type LoudnessOf = (takeId: string) => ((t: number) => number) | null;

export interface Strip {
  render(model: StripModel): void;
  /** Every frame: puts everything where it belongs at the scene's second. */
  frame(headS: number, isPlaying: boolean): void;
  /** Where the play head was in the last frame, px from the left edge of the
   *  page. */
  headX(): number;
}

function button(
  words: string,
  label: string,
  run: (e: MouseEvent) => void,
): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = words;
  b.setAttribute("aria-label", label);
  b.addEventListener("click", run);
  return b;
}

function div(className: string, ...children: HTMLElement[]): HTMLElement {
  const d = document.createElement("div");
  d.className = className;
  d.append(...children);
  return d;
}

/** `path` stretched over the block it is put into. */
function drawing(path: string, width: number): SVGSVGElement {
  const of = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(of, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${HIGH}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(of, "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}

/** One button plays and pauses, and says which. */
function sign(play: HTMLButtonElement, isPlaying: boolean): void {
  const shown = isPlaying ? "❚❚" : "▶";
  if (play.textContent === shown) return;
  play.textContent = shown;
  play.setAttribute("aria-label", isPlaying ? "Pause" : "Play the scene");
}

/** What the strip is made of, and what has to be moved in each frame. */
interface Drawn {
  readonly model: StripModel;
  /** `null`: the block of the take that is recorded. */
  readonly placed: readonly {
    readonly block: HTMLElement;
    readonly take: StripBlock["take"] | null;
  }[];
  readonly dots: readonly {
    readonly dot: StripDot;
    readonly shown: HTMLElement;
  }[];
  readonly over: HTMLElement;
  readonly head: HTMLElement;
  readonly headText: HTMLElement;
  readonly play: HTMLButtonElement;
  readonly toggle: HTMLButtonElement;
}

export function createStrip(
  root: HTMLElement,
  on: StripAsks,
  loudnessOf: LoudnessOf = () => null,
): Strip {
  let drawn: Drawn | null = null;
  /** What was worked out of each recording: its shape for the part of it that
   *  played last. */
  const shapes = new WeakMap<
    (t: number) => number,
    { readonly of: readonly unknown[] } & ReturnType<typeof soundShape>
  >();
  let shownS = stripLengthS(0);
  let drawnHeadS = 0;
  let down: { readonly x: number } | null = null;
  /** The finger has moved so far that it is no tap. */
  let isDragged = false;

  function timeAt(clientX: number, isExact = false): number {
    const { over, model } = drawn!;
    const { left, width } = over.getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (clientX - left) / width));
    if (isExact) return part * shownS;
    return snap(
      model.blocks.map((b) => b.take),
      part * shownS,
      (TAP_PX / width) * shownS,
      model.dots.map((dot) => dot.sceneS),
    );
  }

  /** Puts the play head where `take` was tapped, but not at its end, from
   *  where on it says nothing. */
  function tapInto(take: StripBlock["take"], e: MouseEvent): void {
    // A keyboard points nowhere.
    if (e.clientX === 0 && e.clientY === 0) return on.seek(take.startS);
    const s = timeAt(e.clientX);
    const isAtEnd = s >= endOf(take) - SAME_MOMENT_S;
    on.seek(isAtEnd ? timeAt(e.clientX, true) : s);
  }

  /** The sound of `take`, worked out once. */
  function soundOf(take: StripBlock["take"]): SVGSVGElement | null {
    const { takeId, lengthS, fromS, pauses } = take;
    const loudnessAt = loudnessOf(takeId);
    if (loudnessAt === null) return null;
    const of = [lengthS, fromS, pauses];
    let shape = shapes.get(loudnessAt);
    if (shape === undefined || of.some((v, i) => v !== shape!.of[i])) {
      const heardAt = (s: number): number => {
        const t = takeSecondAfter(take, s);
        // Of a word that was cropped nothing is heard.
        return restAt(pauses, t) === null ? loudnessAt(t) : 0;
      };
      shape = { of, ...soundShape(heardAt, lengthS) };
      shapes.set(loudnessAt, shape);
    }
    return drawing(shape.path, shape.width);
  }

  const isAt = (dot: StripDot): boolean =>
    Math.abs(dot.sceneS - drawnHeadS) < SAME_MOMENT_S;

  /** `hit` or the one of its lane that is nearer to the finger: they may
   *  overlap. A second tap means the take below. */
  function tapDot(hit: StripDot, e: MouseEvent): void {
    const { dots, over } = drawn!;
    const { left, width } = over.getBoundingClientRect();
    const tappedS = ((e.clientX - left) / width) * shownS;
    const farS = (dot: StripDot) => Math.abs(dot.sceneS - tappedS);
    // A keyboard points nowhere.
    const isPointed = e.clientX !== 0 || e.clientY !== 0;
    const dot = dots
      .map((one) => one.dot)
      .filter(({ actorId }) => isPointed && actorId === hit.actorId)
      .reduce((a, b) => (farS(b) < farS(a) ? b : a), hit);
    if (dot.isPicked && isAt(dot)) on.select(dot.takeId);
    else on.goTo(dot);
  }

  function dotOf(dot: StripDot, name: string): HTMLElement {
    const { n, sceneS } = dot;
    const label = `Pin ${n} of the ${name}, ${clock(sceneS)}`;
    const shown = button(String(n), label, (e) => tapDot(dot, e));
    shown.className = dot.isPicked ? "pin picked" : "pin";
    return shown;
  }

  /** Where a finger that drags has put the play head. */
  let heldS: number | null = null;
  /** Holds the finger, so it stays on the page all the time: taken out of it,
   *  even to be put back at once, it would never hear where that is lifted. */
  const area = div("lanes");
  function touch(): void {
    area.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX };
      isDragged = false;
      heldS = null;
    });
    area.addEventListener("pointermove", (e) => {
      if (down === null) return;
      if (!isDragged && Math.abs(e.clientX - down.x) < TAP_PX) return;
      isDragged = true;
      // From here on the finger moves the play head, whatever it is over,
      // and its end is no click on a block.
      area.setPointerCapture(e.pointerId);
      heldS = timeAt(e.clientX);
      on.seek(heldS, true);
    });
    area.addEventListener("click", (e) => {
      if (isDragged || (e.target as Element).closest("button, .name")) return;
      const { look, canOpen } = drawn!.model;
      if (look === "thin" && canOpen) on.toggle();
      else on.seek(timeAt(e.clientX));
    });
    for (const end of ["pointerup", "pointercancel"]) {
      area.addEventListener(end, () => {
        down = null;
        if (heldS !== null) on.seek(heldS);
        heldS = null;
      });
    }
  }
  touch();

  function blockOf(
    { take, look, isMissing, hasSound }: StripBlock,
    name: string,
    of: StripModel["look"],
  ): HTMLElement {
    const isOpen = of === "open";
    const span = `${clock(take.startS)} to ${clock(endOf(take))}`;
    const words = isOpen && take.lengthS >= WORDS_FROM_S;
    const block = button(
      words ? clock(take.lengthS) : "",
      `${name}, ${span}${isMissing ? ", cannot be played" : ""}`,
      (e) => (of === "desk" ? tapInto(take, e) : on.select(take.takeId)),
    );
    const sound = hasSound && hasRoom(of) ? soundOf(take) : null;
    if (sound !== null) block.prepend(sound);
    block.className = ["block", look, isMissing ? "missing" : ""]
      .filter(Boolean)
      .join(" ");
    if (!hasRoom(of)) block.tabIndex = -1;
    return block;
  }

  /** Who it is: a button where a tap does something. */
  function nameOf(
    { actorId, name, tap }: StripLane,
    look: StripModel["look"],
  ): HTMLElement {
    if (look === "desk") {
      const plain = document.createElement("span");
      plain.textContent = name;
      return plain;
    }
    const verb = { add: "Add", play: "Play", select: "Select" }[tap];
    const label = button(name, `${verb} the ${name}`, () => on.pick(actorId));
    if (look !== "open") label.tabIndex = -1;
    return label;
  }

  function muteOf({ actorId, name, isMuted }: StripLane): HTMLElement {
    const mute = button("", `Mute ${name}`, () => on.mute(actorId));
    mute.className = "mute";
    mute.setAttribute("aria-pressed", String(isMuted));
    mute.insertAdjacentHTML("afterbegin", SPEAKER);
    return mute;
  }

  function render(model: StripModel): void {
    const isOpen = model.look === "open";
    // All in it is made anew: what the person had scrolled to and what had
    // the focus is not to be lost.
    const scrolled = root.querySelector(".rows")?.scrollTop ?? 0;
    const focused = root.contains(document.activeElement)
      ? document.activeElement?.getAttribute("aria-label")
      : null;
    const isAnother = drawn?.model.look !== model.look;
    root.className = `strip ${model.look}`;
    const placed: { block: HTMLElement; take: StripBlock["take"] | null }[] =
      [];
    const dots: { dot: StripDot; shown: HTMLElement }[] = [];
    const lanes = model.lanes.map((lane) => {
      const { actorId, name } = lane;
      const track = div("track");
      for (const block of model.blocks) {
        if (block.take.actorId !== actorId) continue;
        const shown = blockOf(block, name, model.look);
        placed.push({ block: shown, take: block.take });
        track.append(shown);
      }
      if (model.live?.actorId === actorId) {
        const shown = div("block");
        placed.push({ block: shown, take: null });
        track.append(shown);
      }
      for (const dot of isOpen ? model.dots : []) {
        if (dot.actorId !== actorId) continue;
        const shown = dotOf(dot, name);
        dots.push({ dot, shown });
        track.append(shown);
      }
      const label = nameOf(lane, model.look);
      label.classList.add("name");
      const classes = [
        "lane",
        lane.isNow ? "now" : "",
        lane.isUsed ? "" : "unused",
        lane.isMuted ? "muted" : "",
      ];
      const mute = lane.isUsed && hasRoom(model.look) ? [muteOf(lane)] : [];
      const row = div(
        classes.filter(Boolean).join(" "),
        ...[...mute, label, track],
      );
      row.style.setProperty("--colour", laneColour(lane.n));
      return row;
    });
    const headText = document.createElement("b");
    const head = div("head", headText);
    const over = div("over", head);
    const rows = div("rows", ...lanes);
    area.replaceChildren(rows, over);
    const play = button("▶", "Play the scene", on.playPause);
    const toggle = button(
      isOpen ? "✕" : "▲",
      isOpen ? "Close the takes" : "Open the takes",
      on.toggle,
    );
    toggle.className = "toggle";
    play.disabled = toggle.disabled = model.look === "still";
    play.style.visibility = model.blocks.length > 0 ? "" : "hidden";
    toggle.style.visibility = model.canOpen ? "" : "hidden";
    if (area.parentNode === root) {
      drawn!.play.replaceWith(play);
      drawn!.toggle.replaceWith(toggle);
    } else root.replaceChildren(play, area, toggle);
    drawn = { model, placed, dots, over, head, headText, play, toggle };
    // Whose sheet was just opened is seen, however many there are.
    if (isAnother) rows.querySelector(".now")?.scrollIntoView?.(NEAREST);
    else rows.scrollTop = scrolled;
    if (focused) {
      const again = [...root.querySelectorAll("button")].find(
        (one) => one.getAttribute("aria-label") === focused,
      );
      again?.focus({ preventScroll: true });
    }
  }

  function frame(headS: number, isPlaying: boolean): void {
    if (drawn === null) return;
    drawnHeadS = headS;
    const { model, placed, dots, head, headText, play } = drawn;
    sign(play, isPlaying);
    // A strip that shrinks or grows under a dragging finger cannot be aimed.
    if (down === null || !isDragged) {
      const lastS = sceneLengthS(model.blocks.map((b) => b.take));
      shownS = stripLengthS(Math.max(headS, lastS));
    }
    const share = (s: number): string => `${(100 * s) / shownS}%`;
    const liveS = model.live?.startS ?? 0;
    const live = { startS: liveS, lengthS: Math.max(0, headS - liveS) };
    for (const { block, take } of placed) {
      const { startS, lengthS } = take ?? live;
      block.style.left = share(startS);
      block.style.width = share(lengthS);
    }
    for (const { dot, shown } of dots) {
      shown.style.left = share(dot.sceneS);
      shown.classList.toggle("now", isAt(dot));
    }
    head.style.left = share(headS);
    headText.textContent = clock(headS);
  }
  function headX(): number {
    if (drawn === null) return 0;
    const { left, width } = drawn.over.getBoundingClientRect();
    return left + (drawnHeadS / shownS) * width;
  }
  return { render, frame, headX };
}
