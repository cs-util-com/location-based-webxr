/**
 * Where the figures of the skeleton page come from: the built-in characters,
 * those saved on this device, drawn ones, and a picture file.
 *
 * Sidecar: `figure-source.ts.md`.
 */

import type { CutClient } from "../../characters/cut-client";
import { isBrokenSheet, whyNotCut } from "../../characters/cut-words";
import { CUT_PHASES, type SheetAnalysis } from "../../characters/sheet-analyze";
import { characterOf } from "../../theater/characters";
import type { FoundHead } from "../../theater/head-finder";
import {
  canvasOf,
  penOf,
  pixelsOf,
  planSheet,
} from "../../theater/library-sheet";
import { savedFigure } from "../../theater/kept-skeleton";
import { makePicture, readFigure } from "../../theater/own-picture";
import { createSavedCharacters } from "../../theater/saved-characters";
import type { FigureSheet } from "../../theater/sheet-paint";
import {
  figureOfCut,
  figureOfSaved,
  type FigureDrawings,
} from "./figure-drawings";
import { DRAWN_FIGURES, DRAWN_SIZE, paintDrawn } from "./drawn-figures";

export interface FoundFigure {
  readonly key: string;
  readonly name: string;
  readonly sheet: FigureSheet;
  /** How its neck was found. */
  readonly sure: FoundHead["sure"];
  /** Those of its sheet; none for one that is no sheet. */
  readonly drawings?: FigureDrawings;
}

export interface FigureChoice {
  readonly name: string;
  /** Rejects, with words to show, when no figure can be made of it. */
  readonly load: (tell: (words: string) => void) => Promise<FoundFigure>;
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
      const figure = await figureOfSaved(library, id);
      return { key: savedFigure(id), name, ...figure };
    },
  }));
}

/** The same file is known again. */
const fileKey = ({ name, size, lastModified }: File): string =>
  `${name}:${size}:${lastModified}`;
const plainName = (file: File): string => file.name.replace(/\.[^.]*$/, "");

/** One figure on clear ground. */
async function singleFigure(file: File): Promise<FoundFigure> {
  const { file: png, look, sure } = await makePicture({ picture: file });
  const pictures = await readFigure(png, look);
  return {
    key: `file:${fileKey(file)}`,
    name: plainName(file),
    sheet: { pictures, layout: look },
    sure,
  };
}

/** A sheet of the character maker, or a picture of one figure: which of them it
 *  is, the maker's cut says. */
export const pictureFigure = (file: File, cutter: CutClient): FigureChoice => ({
  name: file.name,
  load: async (tell) => {
    const steps = new Map(CUT_PHASES.map(({ id, label }) => [id, label]));
    let cut: SheetAnalysis;
    try {
      cut = await cutter.cut(file, {}, (phase, state) => {
        if (state === "running") tell(`${steps.get(phase)!}…`);
      });
    } catch (cause) {
      if (!isBrokenSheet(cause)) return singleFigure(file);
      throw new Error(await whyNotCut(cause, file), { cause });
    }
    return {
      key: `sheet:${fileKey(file)}`,
      name: plainName(file),
      ...figureOfCut(cut),
    };
  },
});
