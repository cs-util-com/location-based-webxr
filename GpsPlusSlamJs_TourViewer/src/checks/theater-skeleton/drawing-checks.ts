/**
 * What the page says of the single drawings of a sheet: what the checks found,
 * and why one cannot be left out.
 *
 * Sidecar: `drawing-checks.ts.md`.
 */

import { ALWAYS_IN } from "../../characters/character-record";
import { NO_BACK, WRONG_HAND } from "../../characters/cut-notes";
import type { TalkChoice } from "../../characters/maker-draft";
import { talkWords } from "../../characters/talk-choice";
import type { TalkCheck } from "./mending-slice";
import type { ShownFigure } from "./skeleton-slice";

const [FIRST, TALKING, BACK] = [0, 1, ALWAYS_IN] as const;

interface DrawingCheck {
  /** Under the drawing on the canvas. */
  readonly short: string;
  /** Where it is open. */
  readonly long: string;
}

const upperFirst = (words: string): string =>
  words.charAt(0).toUpperCase() + words.slice(1);

/** What is wrong with drawings, by their numbers. `picture`: that of the sheet
 *  as long as it is open, which alone tells how it talks. */
export function drawingChecks(
  { drawings, isBackTheWrongWay }: ShownFigure,
  picture: { readonly talk: TalkChoice; readonly check: TalkCheck } | null,
): ReadonlyMap<number, DrawingCheck> {
  const found = new Map<number, DrawingCheck>();
  if (drawings.length === 0) return found;
  const back = drawings.find(({ index }) => index === BACK);
  if (!drawings.some(({ index }) => index >= BACK)) {
    found.set(FIRST, { short: "No back", long: NO_BACK });
  }
  if (isBackTheWrongWay && back && !back.isOut) {
    const long = `${upperFirst(WRONG_HAND)} If it is wrong, leave this drawing out.`;
    found.set(BACK, { short: "Wrong hand?", long });
  }
  if (picture?.talk === "drawn" && picture.check.jitter) {
    const long = `${talkWords(picture.check)} "Steady body" under More, "How it talks", keeps it still.`;
    found.set(TALKING, { short: "Unsteady body", long });
  }
  return found;
}

/** Why a drawing has to stay; empty when it can be left out. */
export function whyItStays(index: number, isSaved: boolean): string {
  if (index === FIRST) {
    return "This drawing cannot be left out: the figure and its skeleton are made of it.";
  }
  if (index < ALWAYS_IN) {
    return "This drawing cannot be left out: the figure talks and points with the first row.";
  }
  return isSaved
    ? ""
    : "Save the character first. Then you can leave this out.";
}
