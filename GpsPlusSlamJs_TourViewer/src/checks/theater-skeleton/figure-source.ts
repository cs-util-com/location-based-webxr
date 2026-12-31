/**
 * Where the figures of the skeleton page come from: the built-in characters,
 * those saved on this device, and drawn ones. What comes out of a file is in
 * `picture-figures.ts`.
 *
 * Sidecar: `figure-source.ts.md`.
 */

import type { SaveRequest } from "../../characters/character-library";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import type { Rest } from "../../theater/carried-skeleton";
import { characterOf } from "../../theater/characters";
import type { FoundHead } from "../../theater/head-finder";
import {
  canvasOf,
  penOf,
  pixelsOf,
  planSheet,
} from "../../theater/library-sheet";
import { savedFigure } from "../../theater/kept-skeleton";
import { createSavedCharacters } from "../../theater/saved-characters";
import type { FigureSheet } from "../../theater/sheet-paint";
import type { Skeleton } from "../../theater/skeleton";
import { figureOfSaved, type FigureDrawings } from "./figure-drawings";
import { DRAWN_FIGURES, DRAWN_SIZE, paintDrawn } from "./drawn-figures";

export interface FoundFigure {
  readonly key: string;
  readonly name: string;
  readonly sheet: FigureSheet;
  /** How its neck was found. */
  readonly sure: FoundHead["sure"];
  /** Those of its sheet; none for one that is no sheet. */
  readonly drawings?: FigureDrawings;
  /** A picture of one figure, which is never saved: the page alone has it. */
  readonly isAlone?: true;
  /** Its id in the library, for a character of this device. */
  readonly libraryId?: string;
  /** The skeleton it comes with; missing: the one that is kept under `key`. */
  readonly skeleton?: Skeleton | null;
  /** The picture it was cut from just now, which can be cut in another way. */
  readonly source?: {
    readonly file: File;
    readonly cut: SheetAnalysis;
  };
  /** The figure that this one is a new cut of. */
  readonly replaces?: {
    readonly key: string;
    readonly isStillThere: boolean;
    /** Where that one stood, in the pictures of this one. */
    readonly rest: Rest;
  };
  /** Said once it is there. */
  readonly news?: string;
  /** For one that should be in the library and could not be saved. */
  readonly unsaved?: Unsaved;
}

/** What is needed to save it again. */
interface Unsaved {
  readonly request: SaveRequest;
  readonly reason: string;
  /** This browser keeps no characters at all: to open it again is no help. */
  readonly isInVain: boolean;
}

export interface FigureChoice {
  readonly name: string;
  /** Rejects, with words to show, when no figure can be made of it. */
  readonly load: (tell: (words: string) => void) => Promise<FoundFigure | null>;
  /** What became of it when another one was asked for meanwhile. */
  readonly late?: {
    readonly found: (found: FoundFigure) => void;
    readonly failed: (words: string) => void;
  };
}

/** The characters that this page paints itself. */
export const BUILT_IN: readonly FigureChoice[] = (
  [
    ["king", "King"],
    ["jester", "Jester"],
    ["squirrel", "Squirrel"],
  ] as const
).map(([id, name]) => ({
  name,
  load: () => {
    const key = `builtin:${id}`;
    const sheet = characterOf(key)!.paint();
    return Promise.resolve({ key, name, sheet, sure: "neck" as const });
  },
}));

export const DRAWN: readonly FigureChoice[] = DRAWN_FIGURES.map((figure) => ({
  name: figure.name,
  load: () => {
    const picture = canvasOf(DRAWN_SIZE.w, DRAWN_SIZE.h);
    paintDrawn(figure, penOf(picture));
    const plan = planSheet([pixelsOf(picture)])!;
    const { x, y, w, h } = plan.box;
    const idle = canvasOf(w, h);
    penOf(idle).drawImage(picture, -x, -y);
    return Promise.resolve({
      key: `drawn:${figure.id}`,
      name: figure.name,
      sheet: { pictures: { idle }, layout: plan.layout },
      sure: plan.sure,
    });
  },
}));

/** One that is saved on this device. Rejects when it is gone. */
export const savedCharacter = (
  { libraryId, name }: { readonly libraryId: string; readonly name: string },
  library = createSavedCharacters(),
): FigureChoice => ({
  name,
  load: async () => ({
    ...{ key: savedFigure(libraryId), name, libraryId },
    ...(await figureOfSaved(library, libraryId)),
  }),
});

/** Newest first. Rejects, with words to show, when this browser keeps none. */
export async function savedFigures(
  library = createSavedCharacters(),
): Promise<FigureChoice[]> {
  return (await library.list()).map(({ id, name }) =>
    savedCharacter({ libraryId: id, name }, library),
  );
}
