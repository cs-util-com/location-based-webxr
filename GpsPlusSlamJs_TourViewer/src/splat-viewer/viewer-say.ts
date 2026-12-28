/**
 * The one line of words over the picture: what a person needs to know at
 * this place and moment, or nothing. Pure.
 *
 * @see viewer-say.ts.md
 */

import {
  type Beyond,
  beyond,
  hereOf,
  isAtEnd,
  isComing,
  lookAt,
  mainActionOf,
  phaseOf,
  reachOf,
  runsOf,
  shownStretches,
  SIDE_STEP_M,
  type FreeWay,
  type ViewerState,
} from "./viewer-slice.js";
import { seamWords } from "./viewer-words.js";

/** Metres before a worse stretch from which on it is named. */
const WARN_AHEAD_M = 6;
/** Metres behind a seam in which it still is. */
const STILL_M = 4;

const WAY_WORDS: Readonly<Record<FreeWay, string>> = {
  thumbs:
    "Left thumb moves, right thumb looks. You go where you look, so look up to rise.",
  glide:
    "Drag to look. Hold still to glide ahead. Two fingers move sideways and up, or closer.",
  turn: "Drag to turn the place. Two fingers move it, or bring it closer. Tap a thing twice to turn around it.",
};
const KEY_WORDS = " On a keyboard: W A S D, Q and E for down and up.";

/** Why the file is not walked but looked at. */
export function noLineWords(s: ViewerState): string {
  if (s.pieces !== null) return "";
  const seen = s.stretches.length === 1 ? "it" : "each stretch";
  return s.lineDamaged
    ? `The way you walked is damaged in this file, so you see ${seen} from outside.`
    : `This file does not say where you walked, so you see ${seen} from outside.`;
}

/** Why the walk goes on only after a gap. */
function gapWords({ missingM, refusedM }: Beyond): string {
  if (missingM === 0) {
    return "Your phone lost its place here. The walk goes on a little further.";
  }
  const metres = String(Math.round(missingM));
  if (refusedM === 0) {
    return `${metres} m are missing here. They are not in the file.`;
  }
  // The gap starts a little before its first stretch, hence not exactly.
  return missingM - refusedM < 1
    ? `The next ${metres} m could not be opened on this device.`
    : `The next ${metres} m cannot be shown. Some could not be opened on this device, the others are not in the file.`;
}

/** What is said on the walk about the place itself. */
function placeWords(s: ViewerState): string {
  if (isAtEnd(s)) return "Your walk ends here.";
  const next = beyond(s, 1);
  if (mainActionOf(s) === "cross" && next !== null) {
    return gapWords(next);
  }
  const here = hereOf(s);
  const usable = shownStretches(s);
  const at = usable.findIndex((x) => x === here);
  const [before, after] = [usable[at - 1], usable[at + 1]];
  if (here === undefined) return "";
  const run = runsOf(s).find((r) => r.fromM <= s.atM && s.atM <= r.toM);
  const reach = reachOf(s);
  if (run !== undefined && reach.toM < run.toM && s.atM > reach.toM - 1) {
    return isComing(s, 1) ? "The next stretch is still opening." : "";
  }
  const left = here.toM - s.atM;
  if (
    after !== undefined &&
    after.fromM - here.toM < 1 &&
    left < WARN_AHEAD_M
  ) {
    const words = seamWords(
      lookAt(s, here),
      { look: lookAt(s, after), stretch: after },
      left,
    );
    if (words !== "") return words;
  }
  const gone = s.atM - here.fromM;
  if (before !== undefined && gone < STILL_M) {
    return seamWords(
      lookAt(s, before),
      { look: lookAt(s, here), stretch: here },
      -gone,
    );
  }
  return "";
}

export interface SayOptions {
  readonly touch: boolean;
  /** Nothing has moved for a moment. */
  readonly quiet: boolean;
}

/** What is said now; "" for nothing. */
export function sayOf(s: ViewerState, { touch, quiet }: SayOptions): string {
  if (phaseOf(s) !== "view" || s.leap !== null || s.card) return "";
  if (s.free !== null) {
    const words = WAY_WORDS[s.free.way];
    return s.free.learnt ? "" : touch ? words : words + KEY_WORDS;
  }
  if (s.pieces === null) return s.knows.move ? "" : noLineWords(s);
  if (s.lift > 0.4) {
    return "This is your walk. It only looks right from the line you walked.";
  }
  if (Math.abs(s.aside.side) > SIDE_STEP_M * 0.8) {
    return "Further off, it falls apart. It only looks right from where you walked.";
  }
  const place = placeWords(s);
  if (place !== "" || s.walking) return place;
  if (!s.knows.move) {
    return touch
      ? "Swipe up to walk, sideways to look around"
      : "Scroll to walk, drag to look around";
  }
  const started = s.atM - (runsOf(s)[0]?.fromM ?? 0) > 1;
  const ahead = mainActionOf(s) === "walk";
  return !s.knows.rise && quiet && started && ahead
    ? "Hold still, then drag up to see the whole walk"
    : "";
}
