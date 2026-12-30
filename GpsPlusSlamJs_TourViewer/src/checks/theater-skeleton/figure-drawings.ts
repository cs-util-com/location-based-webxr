/**
 * The drawings of a sheet beside its figure: how large each is against the
 * first one, and whether strike, cast and guard have its stance, so that its
 * skeleton can bend them.
 *
 * Sidecar: `figure-drawings.ts.md`.
 */

import { POSE_NAMES } from "../../characters/character-record";
import { canvasOf as canvasOfImage } from "../../characters/maker-preview";
import { ACTION_SCALE, BASELINE } from "../../characters/sheet-align";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import { sheetCells } from "../../character-canvas";
import type { Pixels } from "../../theater/figure-picture";
import { ACTS, POSES, type ActId, type Pose } from "../../theater/figure-poses";
import {
  asTall,
  canvasOf,
  cutOut,
  edgesOf,
  penOf,
  performerIn,
  pixelsOf,
  type Box,
  type Performer,
} from "../../theater/library-sheet";
import type { SavedCharacters } from "../../theater/saved-characters";
import type { Skeleton, Spot } from "../../theater/skeleton";
import {
  AS_IT_IS,
  SAME_STANCE,
  stanceOf,
  type CellDrawing,
  type Fit,
} from "../../theater/stance";

/** One drawing of the sheet in its cell. */
interface SheetDrawing {
  /** Which one, from 0. */
  readonly index: number;
  readonly picture: HTMLCanvasElement;
  /** A pixel of it is so many of the first drawing. */
  readonly scale: number;
}

/** A drawing without the air around it. Lengths are heights of the figure. */
export interface ShownDrawing {
  readonly index: number;
  readonly name: string;
  readonly picture: HTMLCanvasElement;
  readonly wide: number;
  readonly high: number;
}

/** Where a picture of its own is against that of the figure, in heights of
 *  that. */
export interface Frame {
  readonly high: number;
  /** How far it reaches up further. */
  readonly above: number;
  /** How far its lower edge is under the line of the feet. */
  readonly under: number;
}

/** A drawing that a movement shows in place of the first one. */
interface OwnDrawing {
  readonly id: ActId;
  /** What of the outline it shares with the first one. */
  readonly share: number;
  /** It has the stance of the first one: its skeleton bends it. */
  readonly isBent: boolean;
  readonly picture: HTMLCanvasElement;
  readonly frame: Frame;
}

export interface FigureDrawings {
  readonly shown: readonly ShownDrawing[];
  readonly own: readonly OwnDrawing[];
}
export const NO_DRAWINGS: FigureDrawings = Object.freeze({
  shown: [],
  own: [],
});

const feetOf = ({ height }: Pick<Pixels, "height">): number =>
  Math.round(height * BASELINE);

/** The skeleton of the figure for a picture that reaches further. */
export function skeletonIn(
  skeleton: Skeleton,
  { high, above }: Frame,
): Skeleton {
  const moved = ([x, y]: Spot): Spot => [x / high, (y + above) / high];
  const { points, held } = skeleton;
  const all = <T extends object>(of: T): T =>
    Object.fromEntries(
      Object.entries(of).map(([name, spot]) => [name, moved(spot as Spot)]),
    ) as T;
  return {
    ...skeleton,
    points: all(points),
    ...(held && {
      held: Object.fromEntries(
        Object.entries(held).map(([side, thing]) => [side, all(thing)]),
      ),
    }),
  };
}

/** `drawing` over the first one, whose figure is in `box` of a cell of
 *  `width` and `height`. */
function placedOver(
  { width, height }: Pick<Pixels, "width" | "height">,
  box: Box,
  { picture, scale }: SheetDrawing,
  { size, right, up }: Fit,
): Pick<OwnDrawing, "picture" | "frame"> {
  const by = scale * size;
  const feet = feetOf({ height });
  const [left, top] = [
    width / 2 + right - (picture.width / 2) * by,
    feet - up - feetOf(picture) * by,
  ];
  const edges = edgesOf(pixelsOf(picture));
  const middle = width / 2;
  // The same middle: there the skeleton has its 0.
  const half = Math.ceil(
    Math.max(
      box.w / 2,
      middle - (left + edges.left * by),
      left + edges.right * by - middle,
    ),
  );
  const upper = Math.floor(Math.min(box.y, top + edges.top * by));
  const lower = Math.ceil(Math.max(box.y + box.h, top + edges.bottom * by));
  const canvas = canvasOf(2 * half, lower - upper);
  const pen = penOf(canvas);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(
    picture,
    left - middle + half,
    top - upper,
    picture.width * by,
    picture.height * by,
  );
  return {
    picture: canvas,
    frame: {
      high: (lower - upper) / box.h,
      above: (box.y - upper) / box.h,
      under: (lower - feet) / box.h,
    },
  };
}

function shownOf(
  { index, picture, scale }: SheetDrawing,
  { h }: Box,
): ShownDrawing {
  const { left, right, top, bottom } = edgesOf(pixelsOf(picture));
  const canvas = canvasOf(right - left, bottom - top);
  penOf(canvas).drawImage(picture, -left, -top);
  return {
    ...{ index, name: POSE_NAMES[index]!, picture: canvas },
    wide: (canvas.width * scale) / h,
    high: (canvas.height * scale) / h,
  };
}

/** What a page shows of the drawings of a sheet, whose first one is cut to
 *  `box`. */
function drawingsOf(
  drawings: readonly SheetDrawing[],
  { box, sheet }: ReturnType<typeof performerIn>,
): FigureDrawings {
  const cell = pixelsOf(drawings[0]!.picture);
  const first: CellDrawing = { picture: cell, scale: 1, feet: feetOf(cell) };
  const { crownTop, neck, neckX = 0 } = sheet.layout;
  const inCell = (part: number): number => (box.y + part * box.h) / cell.height;
  const layout = {
    crownTop: inCell(crownTop),
    neck: inCell(neck),
    neckX: (neckX * box.h) / cell.height,
  };
  const own = ACTS.flatMap((id): OwnDrawing[] => {
    const poses: readonly Pose[] = POSES;
    const wanted = poses.find((pose) => pose.id === id)?.own?.drawing;
    const drawing = drawings.find(({ index }) => index === wanted);
    if (drawing === undefined) return [];
    const picture = pixelsOf(drawing.picture);
    const other = { picture, scale: drawing.scale, feet: feetOf(picture) };
    const { share, fit } = stanceOf(first, other, layout);
    const isBent = share >= SAME_STANCE;
    const placed = placedOver(cell, box, drawing, isBent ? fit : AS_IT_IS);
    return [{ id, share, isBent, ...placed }];
  });
  return { shown: drawings.map((one) => shownOf(one, box)), own };
}

export interface DrawnFigureSheet extends Pick<Performer, "sheet" | "sure"> {
  readonly drawings: FigureDrawings;
}

function figureOf(
  mouths: readonly HTMLCanvasElement[],
  drawings: readonly SheetDrawing[],
): DrawnFigureSheet {
  const back = drawings.find(({ index }) => index === 4);
  const performer = performerIn(
    mouths,
    back && asTall(back.picture, 1 / back.scale),
  );
  const { sheet, sure } = performer;
  return { sheet, sure, drawings: drawingsOf(drawings, performer) };
}

/** The figure of a sheet that was cut. Throws when nobody is in the first
 *  drawing. */
export function figureOfCut({
  frames,
  steadyFrames,
  bottom,
  actions,
}: SheetAnalysis): DrawnFigureSheet {
  const row = (
    from: number,
    part: Pick<NonNullable<typeof actions>, "frames" | "sizes"> | undefined,
    larger: number,
  ): SheetDrawing[] =>
    (part?.frames ?? []).map((frame, i) => ({
      index: from + i,
      picture: canvasOfImage(frame),
      scale: larger / part!.sizes[i]!,
    }));
  const drawings = [
    ...row(0, { frames, sizes: frames.map(() => 1) }, 1),
    ...row(4, bottom, 1),
    ...row(8, actions, 1 / ACTION_SCALE),
  ];
  return figureOf(steadyFrames.slice(0, 3).map(canvasOfImage), drawings);
}

/** The figure of a saved character with all of its drawings. Rejects when it
 *  is gone or cannot be read. */
export async function figureOfSaved(
  library: SavedCharacters,
  id: string,
): Promise<DrawnFigureSheet> {
  const { frames, bottom } = await library.picturesOf(id);
  const upper = await cutOut(frames, sheetCells);
  const lower = bottom ? await cutOut(bottom.picture, sheetCells) : [];
  const drawings: SheetDrawing[] = [
    ...upper.map((picture, index) => ({ index, picture, scale: 1 })),
    ...lower.flatMap((picture, i) => {
      const size = bottom!.sizes[i] ?? null;
      return size === null ? [] : [{ index: 4 + i, picture, scale: 1 / size }];
    }),
  ];
  // One after the other: each that is decoded costs memory.
  for (let index = 8; index < POSE_NAMES.length; index++) {
    const one = await library.actionOf(id, index - 8);
    if (one === null) continue;
    const [picture] = await cutOut(one.picture, (w, h) => [
      { x: 0, y: 0, w, h },
    ]);
    const scale = 1 / (ACTION_SCALE * one.size);
    drawings.push({ index, picture: picture!, scale });
  }
  return figureOf(upper.slice(0, 3), drawings);
}
