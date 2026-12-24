/**
 * Who can be played, by the id a scene names a figure by: how large they are
 * and how they look.
 *
 * Sidecar: `characters.ts.md`.
 */

import type { FigureSize } from "./head-body-map";
import { paintJesterSheet, paintSquirrelSheet } from "./jester-squirrel-sheets";
import { paintKingSheet } from "./king-sheet";
import type { FigureSheet } from "./sheet-paint";

export interface Character {
  readonly size: FigureSize;
  /** Marks it on the strip. */
  readonly colour: string;
  /** Its pictures. Takes a moment. */
  readonly paint: () => FigureSheet;
}

const KING: Character = {
  size: { sizeM: 1.7, headM: 1.36 },
  colour: "#c8374a",
  paint: paintKingSheet,
};
const JESTER: Character = {
  size: { sizeM: 1.7, headM: 1.36 },
  colour: "#2f8f6b",
  paint: paintJesterSheet,
};
const SQUIRREL: Character = {
  size: { sizeM: 0.3, headM: 0.24 },
  colour: "#b8692e",
  paint: paintSquirrelSheet,
};

const CHARACTERS: ReadonlyMap<string, Character> = new Map([
  ["builtin:king", KING],
  ["builtin:jester", JESTER],
  ["builtin:squirrel", SQUIRREL],
]);

/** Whether this page can draw it, and so offers it. */
export const isOffered = (libraryId: string): boolean =>
  CHARACTERS.has(libraryId);

/** One that this page does not know is drawn as the king: its takes still
 *  play. */
export const characterOf = (libraryId: string): Character =>
  CHARACTERS.get(libraryId) ?? KING;
