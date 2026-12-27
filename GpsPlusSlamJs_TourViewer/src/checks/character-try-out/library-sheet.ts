/**
 * A character that the character maker saved on this device, as the theater's
 * figure takes it: the three pictures of its mouth without the air around
 * them, how tall it is, and where its neck is.
 *
 * Sidecar: `library-sheet.ts.md`.
 */

import { sheetCells } from "../../character-canvas";
import type { Pixels } from "../../theater/figure-picture";
import type { FigureSize } from "../../theater/head-body-map";
import type { FigureSheet } from "../../theater/sheet-paint";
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

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Around all that is opaque, `[left, top, right, bottom]`; upside down when
 *  nothing is. */
function edgesOf({ data, width, height }: Pixels) {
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

export interface SheetPlan extends Omit<Performer, "sheet"> {
  /** What of each picture is kept: the same of all of them. */
  readonly box: Box;
  readonly layout: FigureSheet["layout"];
}

/** How the pictures (at rest, half open, wide open) become a figure; `null`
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

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

const penOf = (canvas: HTMLCanvasElement): CanvasRenderingContext2D =>
  canvas.getContext("2d", { willReadFrequently: true })!;

/** The figure of the saved `frames`. Throws when no picture can be read from
 *  them, or nobody is in it. */
export async function performerOf(frames: Blob): Promise<Performer> {
  const bitmap = await createImageBitmap(frames);
  try {
    // The fourth points the way, which nobody does in a play.
    const cells = sheetCells(bitmap.width, bitmap.height).slice(0, 3);
    const pictures = cells.map(({ x, y, w, h }) => {
      const pen = penOf(canvasOf(w, h));
      pen.drawImage(bitmap, -x, -y);
      return pen;
    });
    const plan = planSheet(
      pictures.map((pen) =>
        pen.getImageData(0, 0, pen.canvas.width, pen.canvas.height),
      ),
    );
    if (plan === null) throw new Error("the picture is empty");
    const { box, layout, ...figure } = plan;
    const [idle, half, wide] = pictures.map((pen) => {
      const cut = canvasOf(box.w, box.h);
      penOf(cut).drawImage(pen.canvas, -box.x, -box.y);
      return cut;
    });
    return {
      ...figure,
      sheet: {
        layout,
        pictures: { idle: idle!, "talk-a": half!, "talk-b": wide! },
      },
    };
  } finally {
    bitmap.close();
  }
}
