/**
 * A character that the character maker saved on this device, as the theater's
 * figure takes it: the three pictures of its mouth, and its back where it has
 * one, without the air around them, how tall it is, and where its neck is.
 *
 * Sidecar: `library-sheet.ts.md`.
 */

import { sheetCells } from "../character-canvas";
import type { CharacterFiles } from "../characters/character-library";
import { BASELINE } from "../characters/sheet-align";
import { outlineOf, type Pixels } from "./figure-picture";
import { headCutOf } from "./head-cut";
import type { FigureSize } from "./head-body-map";
import type { FigureSheet } from "./sheet-paint";
import { findHead, type FoundHead } from "./head-finder";

/** A saved character does not say how tall it is: it stands like the king. */
export const PERSON_M = 1.7;

/** Someone who can be tried out. */
export interface Performer {
  readonly sheet: FigureSheet;
  readonly size: FigureSize;
  /** Times its own size, to stand as tall as a person. */
  readonly scale: number;
  readonly sure: FoundHead["sure"];
}

const SOLID = 127;

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Around all that is opaque, `[left, top, right, bottom]`; upside down when
 *  nothing is. */
export function edgesOf({ data, width, height }: Pixels) {
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! <= SOLID) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  return { left, top, right, bottom };
}

export const isEmpty = (picture: Pixels): boolean => {
  const { left, right } = edgesOf(picture);
  return right <= left;
};

export interface SheetPlan extends Omit<Performer, "sheet"> {
  /** What of each picture is kept: the same of all of them. */
  readonly box: Box;
  readonly layout: FigureSheet["layout"];
}

/** What a small round picture of someone shows: this many times the head's
 *  height, so that the shoulders are in it, or its width with some air. */
const FACE = { tall: 1.4, wide: 1.15, above: 0.1 } as const;

/** The square around head and shoulders of the figure in `picture`, pixels.
 *  It can reach over the picture's edge. The maker shrinks a broad figure
 *  until it fits its cell, so its head can be anywhere in it. */
export function faceBoxOf(picture: Pixels, layout: FigureSheet["layout"]): Box {
  const { width, height } = picture;
  const { crownTop, neck, neckX = 0 } = layout;
  const cut = headCutOf([picture], layout);
  const outline = cut?.outline ?? outlineOf(picture);
  const headH = (neck - crownTop) * height;
  // Its middle, not its widest row: that can be a hat or the shoulders.
  const { mid, half } = outline((crownTop * height + neck * height) / 2);
  const isSeen = half > 0;
  const side = Math.max(FACE.tall * headH, isSeen ? FACE.wide * 2 * half : 0);
  const middle = width / 2 + (isSeen ? mid : neckX * height);
  return {
    x: middle - side / 2,
    y: crownTop * height - FACE.above * headH,
    w: side,
    h: side,
  };
}

/** The same of a saved character's first picture; `null` when nobody is in
 *  it. */
export function faceBoxIn(picture: Pixels): Box | null {
  const head = findHead(picture);
  return head && faceBoxOf(picture, head.layout);
}

/** How the pictures (at rest first, then the others) become a figure; `null`
 *  when nobody is in the first. */
export function planSheet(pictures: readonly Pixels[]): SheetPlan | null {
  const [idle] = pictures;
  const head = idle && findHead(idle);
  if (!head) return null;
  const all = pictures.map(edgesOf);
  const middle = idle.width / 2;
  const half = Math.max(
    ...all.map(({ left, right }) => Math.max(middle - left, right - middle)),
  );
  const top = Math.min(...all.map((e) => e.top));
  const h = Math.max(...all.map((e) => e.bottom)) - top;
  const own = all[0]!;
  const sizeM = (PERSON_M * h) / (own.bottom - own.top);
  const part = (ofPicture: number): number =>
    (ofPicture * idle.height - top) / h;
  const layout = {
    crownTop: part(head.layout.crownTop),
    neck: part(head.layout.neck),
    // The box keeps the picture's middle.
    neckX: ((head.layout.neckX ?? 0) * idle.height) / h,
  };
  return {
    box: { x: middle - half, y: top, w: 2 * half, h },
    layout,
    size: { sizeM, headM: sizeM * (1 - (layout.crownTop + layout.neck) / 2) },
    // A hand above the head makes the picture taller, not the figure.
    scale: PERSON_M / sizeM,
    sure: head.sure,
  };
}

export function canvasOf(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

export const penOf = (canvas: HTMLCanvasElement): CanvasRenderingContext2D =>
  canvas.getContext("2d", { willReadFrequently: true })!;

export const pixelsOf = (canvas: HTMLCanvasElement): ImageData =>
  penOf(canvas).getImageData(0, 0, canvas.width, canvas.height);

/** What lies in `file` in the boxes that `boxesIn` gives for its size. Throws
 *  when no picture can be read from it. */
export async function cutOut(
  file: Blob,
  boxesIn: (width: number, height: number) => readonly Box[],
): Promise<HTMLCanvasElement[]> {
  const bitmap = await createImageBitmap(file);
  try {
    return boxesIn(bitmap.width, bitmap.height).map(({ x, y, w, h }) => {
      const canvas = canvasOf(w, h);
      penOf(canvas).drawImage(bitmap, -x, -y);
      return canvas;
    });
  } finally {
    bitmap.close();
  }
}

/** The first `count` pictures of the saved `frames`. Throws when no picture
 *  can be read from them. */
const picturesOf = (
  frames: Blob,
  count: number,
): Promise<HTMLCanvasElement[]> =>
  cutOut(frames, (w, h) => sheetCells(w, h).slice(0, count));

/** The picture at rest of the saved `frames`; none in a sheet too small.
 *  Throws when no picture can be read from them. */
export const idleOf = async (
  frames: Blob,
): Promise<HTMLCanvasElement | undefined> => (await picturesOf(frames, 1))[0];

/** At rest, half open and wide open, of the saved `frames`; as `idleOf`. The
 *  fourth points the way, which nobody does in a play. */
export const mouthsOf = (frames: Blob): Promise<HTMLCanvasElement[]> =>
  picturesOf(frames, 3);

/** What the library has of one. */
export type SavedPictures = Pick<CharacterFiles, "frames" | "bottom">;

/** The figure from behind, as large as it is from the front; none when it was
 *  not drawn or left out. Throws as `mouthsOf`. */
export async function backOf({
  bottom,
}: SavedPictures): Promise<HTMLCanvasElement | undefined> {
  const size = bottom?.sizes[0];
  if (bottom === undefined || typeof size !== "number") return undefined;
  const [back] = await picturesOf(bottom.picture, 1);
  return back && asTall(back, size);
}

/** A drawing of the lower row as tall as the first one: about its feet. What
 *  reached out of the cell then is lost. */
export function asTall(
  picture: HTMLCanvasElement,
  size: number,
): HTMLCanvasElement {
  if (size === 1) return picture;
  const { width: w, height: h } = picture;
  const canvas = canvasOf(w, h);
  const [left, top] = [(w - w / size) / 2, BASELINE * h * (1 - 1 / size)];
  penOf(canvas).drawImage(picture, left, top, w / size, h / size);
  return canvas;
}

/** The figure of saved pictures. Throws when no picture can be read from
 *  them, or nobody is in it. */
export async function performerOf(saved: SavedPictures): Promise<Performer> {
  return performerIn(await mouthsOf(saved.frames), await backOf(saved));
}

/** The figure of the three pictures of its mouth and of its back, all as the
 *  cells of a sheet have them. `box`: what of each cell is kept. Throws when
 *  nobody is in the first. */
export function performerIn(
  mouths: readonly HTMLCanvasElement[],
  behind?: HTMLCanvasElement,
): Performer & { readonly box: Box } {
  const pictures = behind ? [...mouths, behind] : mouths;
  const plan = planSheet(pictures.map(pixelsOf));
  if (plan === null) throw new Error("the picture is empty");
  const { box, layout, ...figure } = plan;
  const [idle, half, wide, back] = pictures.map((picture) => {
    const cut = canvasOf(box.w, box.h);
    penOf(cut).drawImage(picture, -box.x, -box.y);
    return cut;
  });
  return {
    ...figure,
    box,
    sheet: {
      layout,
      pictures: {
        ...{ idle: idle!, "talk-a": half!, "talk-b": wide! },
        ...(back && { back }),
      },
    },
  };
}
