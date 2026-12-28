/**
 * Where the figures of the skeleton page come from: the built-in characters,
 * those saved on this device, drawn ones, and a picture file.
 *
 * Sidecar: `figure-source.ts.md`.
 */

import { characterOf } from "../../theater/characters";
import type { FoundHead } from "../../theater/head-finder";
import {
  canvasOf,
  penOf,
  performerOf,
  pixelsOf,
  planSheet,
} from "../../theater/library-sheet";
import { makePicture, readFigure } from "../../theater/own-picture";
import { createSavedCharacters } from "../../theater/saved-characters";
import type { FigureSheet } from "../../theater/sheet-paint";
import { DRAWN_FIGURES, DRAWN_SIZE, paintDrawn } from "./drawn-figures";

export interface FoundFigure {
  readonly key: string;
  readonly name: string;
  readonly sheet: FigureSheet;
  /** How its neck was found. */
  readonly sure: FoundHead["sure"];
}

export interface FigureChoice {
  readonly name: string;
  /** Rejects, with words to show, when no figure can be made of it. */
  readonly load: () => Promise<FoundFigure>;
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

/** Newest first. Rejects, with words to show, when this browser keeps none. */
export async function savedFigures(
  library = createSavedCharacters(),
): Promise<FigureChoice[]> {
  return (await library.list()).map(({ id, name }) => ({
    name,
    load: async () => {
      const { sheet, sure } = await performerOf(await library.picturesOf(id));
      return { key: `saved:${id}`, name, sheet, sure };
    },
  }));
}

/** One figure on clear ground. */
export const pictureFigure = (file: File): FigureChoice => ({
  name: file.name,
  load: async () => {
    const { file: png, look, sure } = await makePicture({ picture: file });
    const pictures = await readFigure(png, look);
    return {
      // The same file is known again.
      key: `file:${file.name}:${file.size}:${file.lastModified}`,
      name: file.name.replace(/\.[^.]*$/, ""),
      sheet: { pictures, layout: look },
      sure,
    };
  },
});
