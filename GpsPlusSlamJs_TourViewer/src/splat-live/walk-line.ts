/**
 * The line of the walk at the bottom of the picture: a round button that
 * plays and stops, a slider, and the metres walked. It shows what it is given
 * and reports taps.
 *
 * @see walk-line.ts.md
 */

import {
  goesByItself,
  phaseOf,
  scaleOf,
  type ViewerState,
} from "../splat-viewer/viewer-slice.js";

import { canWalk, type LiveState } from "./live-slice.js";

export interface WalkLine {
  /** Metres from the start of the walk. */
  readonly atM: number;
  readonly lengthM: number;
  readonly playing: boolean;
}

/** The line of a saved splat in the picture; null for none to walk on. */
export const lineOf = (s: ViewerState): WalkLine | null =>
  phaseOf(s) === "view" ? placeOn(s) : null;

/** The line of a run: before the first tap on it, and while its pieces are
 *  walked. Null while it calculates, or where there is none. */
export function lineOfRun(live: LiveState, s: ViewerState): WalkLine | null {
  if (!canWalk(live) || live.walk === null) return null;
  return (live.walks ? placeOn(s) : null) ?? { ...live.walk, playing: false };
}

function placeOn(s: ViewerState): WalkLine | null {
  if (s.pieces === null) return null;
  const { fromM, lengthM } = scaleOf(s);
  // On the way behind the cover it is where somebody pointed.
  const atM = (s.leap?.toM ?? s.atM) - fromM;
  return { atM, lengthM, playing: goesByItself(s) };
}

export const WALK_LINE_HTML = `
<div class="walk-line" data-ref="walk" role="group" aria-label="The walk" hidden>
  <button data-ref="play" type="button"></button>
  <input data-ref="slide" type="range" min="0" step="any" aria-label="Where you are on the walk" />
  <span data-ref="metres" aria-hidden="true"></span>
</div>`;

const ICON = {
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12"/>',
} as const;

export interface WalkLineDeps {
  readonly onPlay: () => void;
  /** Metres from the start of the walk. */
  readonly onSlide: (atM: number) => void;
}

/** Throws where the markup is missing. */
export function attachWalkLine(
  root: HTMLElement,
  { onPlay, onSlide }: WalkLineDeps,
): { readonly render: (line: WalkLine | null) => void } {
  const ref = <T extends HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (el === null) throw new Error(`the page has no ${name}`);
    return el;
  };
  const [bar, play] = [ref("walk"), ref("play")];
  const slide = ref<HTMLInputElement>("slide");
  const metres = ref("metres");

  /** A finger is on the slider: its knob stays under it, also where nobody
   *  can stand. */
  let held = false;
  slide.addEventListener("pointerdown", () => {
    held = true;
  });
  for (const type of ["pointerup", "pointercancel", "change", "blur"])
    slide.addEventListener(type, () => {
      held = false;
      if (shown !== null) slide.value = String(shown.atM);
    });
  slide.addEventListener("input", () => onSlide(Number(slide.value)));
  play.addEventListener("click", onPlay);

  let shown: WalkLine | null = null;
  let icon = "";
  return {
    render(line) {
      shown = line;
      bar.hidden = line === null;
      if (line === null) return;
      const { atM, lengthM, playing } = line;
      const next = playing ? "pause" : "play";
      if (icon !== next) {
        icon = next;
        play.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[next]}</svg>`;
        play.setAttribute(
          "aria-label",
          playing ? "Stop walking" : "Walk along",
        );
      }
      const max = String(lengthM);
      if (slide.max !== max) slide.max = max;
      if (!held) slide.value = String(atM);
      const walked = String(Math.round(atM));
      const text = `${walked} m`;
      if (metres.textContent === text) return;
      metres.textContent = text;
      slide.setAttribute(
        "aria-valuetext",
        `${walked} m of ${String(Math.round(lengthM))} m`,
      );
    },
  };
}
