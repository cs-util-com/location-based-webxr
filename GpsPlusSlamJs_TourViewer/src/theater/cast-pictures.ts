/**
 * What the page asks of the pictures that somebody chooses, on the canvases
 * of the browser.
 *
 * Sidecar: `cast-pictures.ts.md`.
 */

import { spawnCutWorker } from "../characters/spawn-cut-worker";
import { pngOf } from "../characters/maker-preview";
import { canvasOf, cutOut, penOf, pixelsOf } from "./library-sheet";
import type { FigureSource, MadePicture } from "./own-picture";
import { makePicture } from "./own-picture";
import { figureOfSheet, type SheetFigure } from "./sheet-figure";
import { behindOf, withoutBehind, type Behind } from "./picture-background";

export interface CastPictures {
  /** Rejects, with words to show, when no figure can be made of it. */
  make(source: FigureSource): Promise<MadePicture>;
  /** The same of a picture that is surely a sheet of poses; `null` when it is
   *  not, or was called off. Rejects when it cannot be cut at all. */
  ofSheet(
    file: Blob,
    of: {
      readonly signal: AbortSignal;
      /** The poses were found and are being cut out. */
      readonly onFound: () => void;
    },
  ): Promise<SheetFigure | null>;
  /** What is behind the figure in the file of a figure with one picture. */
  behind(file: Blob): Promise<Behind>;
  /** The same picture without its even colour. Rejects with words to show. */
  withoutBehind(file: Blob): Promise<Blob>;
}

/** What the page says comes first: each of these takes a moment, and nothing
 *  is drawn meanwhile. */
const drawn = (): Promise<void> => new Promise((next) => setTimeout(next, 30));

async function wholeOf(file: Blob): Promise<ImageData> {
  const [whole] = await cutOut(file, (w, h) => [{ x: 0, y: 0, w, h }]);
  return pixelsOf(whole!);
}

export const castPictures: CastPictures = {
  async make(source) {
    await drawn();
    return makePicture(source);
  },
  async ofSheet(file, of) {
    await drawn();
    return figureOfSheet(file, { ...of, spawn: spawnCutWorker });
  },
  behind: async (file) => behindOf(await wholeOf(file)),
  async withoutBehind(file) {
    await drawn();
    const { width, height, data } = withoutBehind(await wholeOf(file));
    const canvas = canvasOf(width, height);
    const pixels = penOf(canvas).createImageData(width, height);
    pixels.data.set(data);
    penOf(canvas).putImageData(pixels, 0, 0);
    return pngOf(canvas);
  },
};
