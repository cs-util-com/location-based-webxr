/**
 * The strip at the bottom edge: draws lanes, blocks and the play head, and
 * says what a finger meant. It decides nothing.
 *
 * Sidecar: `timeline-strip.ts.md`.
 */

import { SAME_MOMENT_S, type NewTake } from "../theater-document";
import { clock, endOf, sceneLengthS, snap, stripLengthS } from "./timeline";

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** A shorter block has no room for words. */
const WORDS_FROM_S = 3;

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
}

interface StripBlock {
  readonly take: Pick<NewTake, "takeId" | "actorId" | "startS" | "lengthS">;
  /** `draft`: waits for its decision. `fades`: the new take would replace
   *  it. */
  readonly look: "" | "draft" | "fades" | "picked";
  /** Its files are gone: it cannot be played. */
  readonly isMissing: boolean;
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
  /** `still`: thin and not to be touched. `line`: during a take. */
  readonly look: "thin" | "still" | "open" | "line";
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
  readonly seek: (s: number) => void;
  readonly select: (takeId: string) => void;
  readonly pick: (actorId: string) => void;
  readonly toggle: () => void;
  readonly playPause: () => void;
  readonly goTo: (dot: StripDot) => void;
}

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
}

export function createStrip(root: HTMLElement, on: StripAsks): Strip {
  let drawn: Drawn | null = null;
  let shownS = stripLengthS(0);
  let drawnHeadS = 0;
  let down: { readonly x: number } | null = null;
  /** The finger has moved so far that it is no tap. */
  let isDragged = false;

  function timeAt(clientX: number): number {
    const { over, model } = drawn!;
    const { left, width } = over.getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (clientX - left) / width));
    return snap(
      model.blocks.map((b) => b.take),
      part * shownS,
      (TAP_PX / width) * shownS,
      model.dots.map((dot) => dot.sceneS),
    );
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

  function touch(area: HTMLElement, { look, canOpen }: StripModel): void {
    area.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX };
      isDragged = false;
    });
    area.addEventListener("pointermove", (e) => {
      if (down === null) return;
      if (!isDragged && Math.abs(e.clientX - down.x) < TAP_PX) return;
      isDragged = true;
      // From here on the finger moves the play head, whatever it is over,
      // and its end is no click on a block.
      area.setPointerCapture(e.pointerId);
      on.seek(timeAt(e.clientX));
    });
    area.addEventListener("click", (e) => {
      if (isDragged || (e.target as Element).closest("button")) return;
      if (look === "thin" && canOpen) on.toggle();
      else on.seek(timeAt(e.clientX));
    });
    for (const end of ["pointerup", "pointercancel"]) {
      area.addEventListener(end, () => (down = null));
    }
  }

  function blockOf(
    { take, look, isMissing }: StripBlock,
    name: string,
    isOpen: boolean,
  ): HTMLElement {
    const span = `${clock(take.startS)} to ${clock(endOf(take))}`;
    const words = isOpen && take.lengthS >= WORDS_FROM_S;
    const block = button(
      words ? clock(take.lengthS) : "",
      `${name}, ${span}${isMissing ? ", cannot be played" : ""}`,
      () => on.select(take.takeId),
    );
    block.className = ["block", look, isMissing ? "missing" : ""]
      .filter(Boolean)
      .join(" ");
    if (!isOpen) block.tabIndex = -1;
    return block;
  }

  function render(model: StripModel): void {
    const isOpen = model.look === "open";
    root.className = `strip ${model.look}`;
    const placed: { block: HTMLElement; take: StripBlock["take"] | null }[] =
      [];
    const dots: { dot: StripDot; shown: HTMLElement }[] = [];
    const lanes = model.lanes.map(({ actorId, name, n, ...lane }) => {
      const track = div("track");
      for (const block of model.blocks) {
        if (block.take.actorId !== actorId) continue;
        const shown = blockOf(block, name, isOpen);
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
      const verb = { add: "Add", play: "Play", select: "Select" }[lane.tap];
      const label = button(name, `${verb} the ${name}`, () => on.pick(actorId));
      if (!isOpen) label.tabIndex = -1;
      const classes = [
        "lane",
        lane.isNow ? "now" : "",
        lane.isUsed ? "" : "unused",
      ];
      const row = div(classes.filter(Boolean).join(" "), label, track);
      row.style.setProperty("--colour", laneColour(n));
      return row;
    });
    const headText = document.createElement("b");
    const head = div("head", headText);
    const over = div("over", head);
    const area = div("lanes", ...lanes, over);
    touch(area, model);
    const play = button("▶", "Play the scene", on.playPause);
    const toggle = button(
      isOpen ? "✕" : "▲",
      isOpen ? "Close the takes" : "Open the takes",
      on.toggle,
    );
    play.disabled = toggle.disabled = model.look === "still";
    play.style.visibility = model.blocks.length > 0 ? "" : "hidden";
    toggle.style.visibility = model.canOpen ? "" : "hidden";
    root.replaceChildren(play, area, toggle);
    drawn = { model, placed, dots, over, head, headText, play };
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
