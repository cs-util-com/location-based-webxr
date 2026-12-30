/**
 * What to tell an author whose picture could not be cut, and what to do about
 * it: the same words on every page that cuts.
 *
 * Sidecar: `cut-words.ts.md`.
 */

import { isCharacterFile } from "./character-exchange.js";
import { IMPORT_MAX_BYTES } from "./character-import.js";
import { CutFailed } from "./cut-client.js";
import type { FigureRun } from "./sheet-pieces.js";

const EXPLAIN: Readonly<Record<string, string>> = {
  joined:
    "The image AI drew two poses so close together that they touch. This page needs a little empty space between all poses.",
  missing:
    "This page could not tell the figures apart in this picture. It takes a square picture with four rows of four, or two rows of four, or one row of four (resting, two talking, and pointing). If you see fewer, ask the image AI for a new picture. If you see all of them, ask for more empty space between them, so that no hand or tool touches the next figure.",
  extra:
    "One row has four figures, and here are more separate shapes than that. Often that is text, a label or a small extra drawing.",
  rows: "This page saw two rows here. If your picture has 16 drawings, ask the image AI for a square one with four equal rows and empty space around each drawing. A picture with two rows needs four figures in each: resting, two talking and pointing above; from behind, a step, an arm raised and hurt below. Ask the image AI for a new picture, or for more empty space if you see all eight.",
  "rows-joined":
    "A figure of one row touches one of the other, often with a raised tool. Ask the image AI for more empty space between the rows.",
  checkerboard:
    "The image AI painted a grey and white checkerboard to look like transparency. It is part of the picture, so it cannot be cut away.",
  busy: "The background is not one plain colour, so the figures cannot be cut out cleanly.",
  empty: "No figure was found in this picture.",
  "not-image":
    "This file is not a picture. Choose a PNG, JPEG or WebP picture.",
  decode:
    "This picture could not be opened. Choose a PNG, JPEG or WebP picture.",
  "too-big":
    "This picture is very large. Choose a smaller copy (about 2048 x 2048 pixels is plenty).",
  "too-small": "This picture is too small to hold four clear poses.",
};
/** What to do about a sheet of 16, after the words that name its drawings. */
const EXPLAIN_GRID =
  "Each of the 16 drawings needs a cell of its own, with all that belongs to it. Ask the image AI for a new picture: a square one with four equal rows and more empty space around each drawing.";

const FINISHED =
  "This is the file of a finished character. Go to your characters and choose Import character: it then comes with its name and all its poses.";
const UNKNOWN = "Something unexpected went wrong while cutting the picture.";

/** Why the cut of `picture` failed with `error`, in words. Never rejects. */
export async function whyNotCut(
  error: unknown,
  picture: Blob,
): Promise<string> {
  // A character's own file is whole: the image AI cannot help with it.
  const isFinished =
    picture.size <= IMPORT_MAX_BYTES &&
    (await picture.arrayBuffer().then(
      (bytes) => isCharacterFile(new Uint8Array(bytes)),
      () => false,
    ));
  if (isFinished) return FINISHED;
  if (!(error instanceof CutFailed)) return UNKNOWN;
  return error.code.startsWith("cell-")
    ? `${error.message}. ${EXPLAIN_GRID}`
    : (EXPLAIN[error.code] ?? error.message);
}

/** A shape with less than this share of the heaviest one's pixels is a part of
 *  a figure or something beside it. Two drawings that touch are twice as heavy
 *  as one. */
const FIGURE = 0.3;

/** Whether the cut saw several figures beside each other where it did not find
 *  a whole sheet. A picture of one figure is refused, too, but is no sheet. */
export function isBrokenSheet(error: unknown): boolean {
  if (!(error instanceof CutFailed) || error.phase !== "poses") return false;
  if (error.code.startsWith("cell-")) return true;
  const runs = (error.detail["runs"] ?? []) as readonly FigureRun[];
  const heaviest = Math.max(...runs.map(({ mass }) => mass));
  const figures = runs.filter(({ mass }) => mass >= FIGURE * heaviest);
  // What is above one another is one figure whose belt is as white as the
  // paper.
  return figures.some((a) => figures.some((b) => a.x0 + a.x1 > 2 * b.x1));
}
