/**
 * Who can be played, by the id a scene names a figure by, and how large they
 * are.
 *
 * Sidecar: `characters.ts.md`.
 */

import type { FigureSize } from "./head-body-map";

export interface Character {
  readonly size: FigureSize;
  /** Marks it on the strip. */
  readonly colour: string;
}

const KING: Character = {
  size: { sizeM: 1.7, headM: 1.36 },
  colour: "#c8374a",
};

const CHARACTERS: ReadonlyMap<string, Character> = new Map([
  ["builtin:king", KING],
]);

/** Whether this page can draw it, and so offers it. */
export const isOffered = (libraryId: string): boolean =>
  CHARACTERS.has(libraryId);

/** One that this page does not know is drawn as the king: its takes still
 *  play. */
export const characterOf = (libraryId: string): Character =>
  CHARACTERS.get(libraryId) ?? KING;
