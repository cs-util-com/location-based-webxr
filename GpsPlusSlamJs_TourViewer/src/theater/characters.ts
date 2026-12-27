/**
 * Who can be played, by the id a scene names a figure by: how large they are
 * and how they look.
 *
 * Sidecar: `characters.ts.md`.
 */

import type { FigureSize } from "./head-body-map";
import { paintJesterSheet, paintSquirrelSheet } from "./jester-squirrel-sheets";
import { paintKingSheet } from "./king-sheet";
import { figureNamed, sizeOfFigure, type OwnFigure } from "./own-figure";
import type { FigureSheet } from "./sheet-paint";

export interface Character {
  readonly size: FigureSize;
  /** Its pictures. Takes a moment. */
  readonly paint: () => FigureSheet;
  /** How it is drawn when no figure can be made of its pictures. */
  readonly instead?: Character;
}

/** A grown person, and whoever this page knows nothing of. */
export const PERSON: FigureSize = { sizeM: 1.7, headM: 1.36 };
const KING: Character = {
  size: PERSON,
  paint: paintKingSheet,
};
const JESTER: Character = {
  size: PERSON,
  paint: paintJesterSheet,
};
const SQUIRREL: Character = {
  size: { sizeM: 0.3, headM: 0.24 },
  paint: paintSquirrelSheet,
};

const CHARACTERS: ReadonlyMap<string, Character> = new Map([
  ["builtin:king", KING],
  ["builtin:jester", JESTER],
  ["builtin:squirrel", SQUIRREL],
]);

/** One that this page paints itself; `undefined` for any other. */
export const characterOf = (libraryId: string): Character | undefined =>
  CHARACTERS.get(libraryId);

/** Whether this page paints it itself. */
export const isPainted = (libraryId: string): boolean =>
  CHARACTERS.has(libraryId);

type Figures = readonly OwnFigure[] | undefined;

/** Whether it can be played: this page knows it, or it is one of the play's
 *  own `figures`. */
export const isOffered = (libraryId: string, figures?: Figures): boolean =>
  isPainted(libraryId) || figureNamed(figures, libraryId) !== undefined;

/** How large it is in a play with these `figures`; as a person where nobody
 *  knows. */
export function sizeIn(figures: Figures, libraryId: string): FigureSize {
  const own = figureNamed(figures, libraryId);
  return own ? sizeOfFigure(own) : (characterOf(libraryId)?.size ?? PERSON);
}
