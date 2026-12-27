/**
 * The pictures of an own figure, out of its file.
 *
 * Sidecar: `own-picture.ts.md`.
 */

import { cutOut, isEmpty, pixelsOf } from "./library-sheet";
import type { OwnFigure } from "./own-figure";
import { picturesIn, whyNoPicture } from "./picture-file";
import type { FigureSheet } from "./sheet-paint";

/** Rejects for a file that is not the picture of `figure`, before it decodes
 *  any of it, for one that is broken, and for one in which nobody is. */
export async function readFigure(
  file: Blob,
  figure: Pick<OwnFigure, "hasMouths">,
): Promise<FigureSheet["pictures"]> {
  const why = await whyNoPicture(file, figure);
  if (why !== null) throw new Error(why);
  const many = picturesIn(figure);
  const [idle, half, wide] = await cutOut(file, (width, h) => {
    const w = width / many;
    return Array.from({ length: many }, (_, i) => ({ x: i * w, y: 0, w, h }));
  });
  if (isEmpty(pixelsOf(idle!))) throw new Error("the picture is empty");
  return half && wide
    ? { idle: idle!, "talk-a": half, "talk-b": wide }
    : { idle: idle! };
}
