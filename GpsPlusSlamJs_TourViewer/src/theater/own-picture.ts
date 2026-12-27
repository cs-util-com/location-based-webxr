/**
 * The picture file of an own figure: made of what somebody chose, and read
 * again to be drawn.
 *
 * Sidecar: `own-picture.ts.md`.
 */

import { imageInfoOfBlob } from "gps-plus-slam-app-framework/utils/image-header";
import { CUT_SETTINGS } from "../characters/cut-settings";
import { pngOf } from "../characters/maker-preview";
import {
  backOf,
  canvasOf,
  cutOut,
  isEmpty,
  mouthsOf,
  penOf,
  pixelsOf,
  planSheet,
  type Box,
  type SavedPictures,
  type SheetPlan,
} from "./library-sheet";
import type { OwnFigure } from "./own-figure";
import { MOST_DOTS, picturesIn, whyNoPicture } from "./picture-file";
import type { FigureSheet } from "./sheet-paint";

/** Rejects for a file that is not the picture of `figure`, before it decodes
 *  any of it, for one that is broken, and for one in which nobody is. */
export async function readFigure(
  file: Blob,
  figure: Pick<OwnFigure, "hasMouths" | "hasBack">,
): Promise<FigureSheet["pictures"]> {
  const why = await whyNoPicture(file, figure);
  if (why !== null) throw new Error(why);
  const many = picturesIn(figure);
  const all = await cutOut(file, (width, h) => {
    const w = width / many;
    return Array.from({ length: many }, (_, i) => ({ x: i * w, y: 0, w, h }));
  });
  const idle = all[0]!;
  if (isEmpty(pixelsOf(idle))) throw new Error("the picture is empty");
  const [, half, wide] = all;
  return {
    idle,
    ...(figure.hasMouths && { "talk-a": half!, "talk-b": wide! }),
    ...(figure.hasBack && { back: all.at(-1)! }),
  };
}

/** What an own figure is made of: a picture with one figure in it, or the
 *  pictures of a character that the character maker saved. */
export type FigureSource = { readonly picture: Blob } | SavedPictures;

export interface MadePicture {
  readonly file: Blob;
  /** What the play says of it. */
  readonly look: Pick<
    OwnFigure,
    "crownTop" | "neck" | "neckX" | "hasMouths" | "hasBack"
  >;
  /** How the neck was found. */
  readonly sure: SheetPlan["sure"];
}

function smoothPenOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const pen = penOf(canvas);
  pen.imageSmoothingQuality = "high";
  return pen;
}

/** How much smaller something has to be to have at most `most` dots either
 *  way. */
const shrinkOf = (w: number, h: number, most: number): number =>
  Math.min(1, most / w, most / h);

/** The head is looked for in a picture of at most twice the dots that are
 *  kept: in one of twelve million that takes seconds on a phone. */
function shrunk(picture: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = picture;
  const k = shrinkOf(width, height, 2 * MOST_DOTS);
  if (k === 1) return picture;
  const [w, h] = [width, height].map((n) => Math.max(1, Math.round(k * n)));
  const canvas = canvasOf(w!, h!);
  smoothPenOf(canvas).drawImage(picture, 0, 0, w!, h!);
  return canvas;
}

/** The part in `box` of each of the `pictures`, side by side. */
function sideBySide(
  pictures: readonly HTMLCanvasElement[],
  { x, y, w, h }: Box,
): HTMLCanvasElement {
  const k = shrinkOf(w, h, MOST_DOTS);
  const wide = Math.max(1, Math.round(k * w));
  const tall = Math.max(1, Math.round(k * h));
  const canvas = canvasOf(wide * pictures.length, tall);
  pictures.forEach((picture, i) => {
    // Cut before it is placed, or it would reach into the one beside it.
    const one = canvasOf(wide, tall);
    const [by, down] = [wide / w, tall / h];
    const { width, height } = picture;
    const [left, top] = [-x * by, -y * down];
    smoothPenOf(one).drawImage(picture, left, top, width * by, height * down);
    penOf(canvas).drawImage(one, i * wide, 0);
  });
  return canvas;
}

/** The pictures in `source`, as large as they are, that from behind apart. */
async function picturesOf(source: FigureSource): Promise<{
  readonly front: readonly HTMLCanvasElement[];
  readonly back?: HTMLCanvasElement | undefined;
}> {
  const isSaved = "frames" in source;
  const file = isSaved ? source.frames : source.picture;
  const info = await imageInfoOfBlob(file);
  if (info && info.width * info.height > CUT_SETTINGS.maxPixels) {
    throw new Error("This picture is too large for this device.");
  }
  try {
    if (info === null) throw new Error("no kind of picture that is known");
    return isSaved
      ? { front: await mouthsOf(file), back: await backOf(source) }
      : { front: await cutOut(file, (w, h) => [{ x: 0, y: 0, w, h }]) };
  } catch (cause) {
    const words = "This picture could not be opened. PNG, JPEG and WebP work.";
    throw new Error(words, { cause });
  }
}

/** Rejects, with words to show, when no figure can be made of `source`. */
export async function makePicture(source: FigureSource): Promise<MadePicture> {
  const { front, back } = await picturesOf(source);
  const pictures = [...front, ...(back ? [back] : [])].map(shrunk);
  const plan = planSheet(pictures.map(pixelsOf));
  if (plan === null) throw new Error("There is nobody in this picture.");
  const file = await pngOf(sideBySide(pictures, plan.box));
  const look = {
    ...plan.layout,
    ...("frames" in source && { hasMouths: true as const }),
    ...(back && { hasBack: true as const }),
  };
  return { file, look, sure: plan.sure };
}
