/**
 * The drawings of a sheet beside its figure: how large each is against the
 * first one, and whether strike, cast and guard have its stance, so that its
 * skeleton can bend them.
 *
 * Sidecar: `figure-drawings.ts.md`.
 */

import { isBackTheWrongWay } from "../../characters/back-check";
import type {
  CharacterAction,
  SaveRequest,
} from "../../characters/character-library";
import { POSE_NAMES } from "../../characters/character-record";
import { ACTION_SCALE } from "../../characters/sheet-align";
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
import { seenStep, type SeenStep } from "../../theater/step-guess";
import type { SavedCharacters } from "../../theater/saved-characters";
import { withSpots, type Skeleton } from "../../theater/skeleton";
import {
  AS_IT_IS,
  SAME_STANCE,
  stanceOf,
  type CellDrawing,
  type Fit,
} from "../../theater/stance";
import { feetOf, placeOver, type Frame } from "./drawing-place";

/** The first drawing of the lower row, and of the eight below it. */
const [LOWER, SQUARES] = [4, 8] as const;
const BACK = LOWER;
const STEP = 5;

/** One drawing of the sheet in its cell. */
interface SheetDrawing {
  /** Which one, from 0. */
  readonly index: number;
  readonly picture: HTMLCanvasElement;
  /** A pixel of it is so many of the first drawing. */
  readonly scale: number;
  /** Left out: it is only shown, and nothing is made of it. */
  readonly isOut?: boolean;
}

/** A drawing without the air around it. Lengths are heights of the figure. */
export interface ShownDrawing {
  readonly index: number;
  readonly name: string;
  readonly picture: HTMLCanvasElement;
  readonly wide: number;
  readonly high: number;
  /** A person left it out and can take it in again. */
  readonly isOut?: true;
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
  /** Missing where a sheet has none, or none that can walk. */
  readonly step?: StepDrawing;
  /** What the figure holds is probably in the wrong hand in its back. */
  readonly isBackTheWrongWay?: boolean;
}

/** The drawing of a step, which a walk shows from the side. */
export interface StepDrawing {
  readonly seen: SeenStep;
  readonly picture: HTMLCanvasElement;
  readonly frame: Frame;
}
export const NO_DRAWINGS: FigureDrawings = Object.freeze({
  shown: [],
  own: [],
});

/** The skeleton of the figure for a picture that reaches further. */
export const skeletonIn = (
  skeleton: Skeleton,
  { high, above }: Frame,
): Skeleton => withSpots(skeleton, ([x, y]) => [x / high, (y + above) / high]);

/** `drawing` over the first one, whose figure is in `box` of `cell`. */
function placedOver(
  cell: Pick<Pixels, "width" | "height">,
  box: Box,
  { picture, scale }: SheetDrawing,
  fit: Fit,
): Pick<OwnDrawing, "picture" | "frame"> {
  const edges = edgesOf(pixelsOf(picture));
  const placed = placeOver(cell, box, { size: picture, edges, scale }, fit);
  const canvas = canvasOf(placed.canvas.width, placed.canvas.height);
  const pen = penOf(canvas);
  pen.imageSmoothingQuality = "high";
  const { x, y, width, height } = placed.at;
  pen.drawImage(picture, x, y, width, height);
  return { picture: canvas, frame: placed.frame };
}

/** Lets the page answer a finger before it goes on. */
const rest = (): Promise<void> => new Promise((done) => setTimeout(done));

function stepOf(
  placed: Pick<StepDrawing, "picture" | "frame">,
): StepDrawing | null {
  const seen = seenStep(pixelsOf(placed.picture));
  return seen && { ...placed, seen };
}

function shownOf(
  { index, picture, scale, isOut }: SheetDrawing,
  { h }: Box,
): ShownDrawing {
  const { left, right, top, bottom } = edgesOf(pixelsOf(picture));
  const canvas = canvasOf(right - left, bottom - top);
  penOf(canvas).drawImage(picture, -left, -top);
  return {
    ...{ index, name: POSE_NAMES[index]!, picture: canvas },
    wide: (canvas.width * scale) / h,
    high: (canvas.height * scale) / h,
    ...(isOut && { isOut }),
  };
}

/** What a page shows of the drawings of a sheet, whose first one is cut to
 *  `box`. */
async function drawingsOf(
  drawings: readonly SheetDrawing[],
  { box, sheet }: ReturnType<typeof performerIn>,
): Promise<FigureDrawings> {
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
    if (drawing === undefined || drawing.isOut) return [];
    const picture = pixelsOf(drawing.picture);
    const other = { picture, scale: drawing.scale, feet: feetOf(picture) };
    const { share, fit } = stanceOf(first, other, layout);
    const isBent = share >= SAME_STANCE;
    const placed = placedOver(cell, box, drawing, isBent ? fit : AS_IT_IS);
    return [{ id, share, isBent, ...placed }];
  });
  const back = drawings.find(({ index }) => index === BACK);
  const stepping = drawings.find((one) => one.index === STEP && !one.isOut);
  // It has a skeleton of its own to be guessed, which takes as long as all else.
  await rest();
  const step = stepping && stepOf(placedOver(cell, box, stepping, AS_IT_IS));
  await rest();
  return {
    ...(step && { step }),
    ...{ shown: drawings.map((one) => shownOf(one, box)), own },
    isBackTheWrongWay:
      back !== undefined && isBackTheWrongWay(cell, pixelsOf(back.picture)),
  };
}

type Drawings = Pick<SavedCharacters, "picturesOf" | "actionOf" | "leftOutOf">;

export interface DrawnFigureSheet extends Pick<Performer, "sheet" | "sure"> {
  readonly drawings: FigureDrawings;
}

async function figureOf(
  mouths: readonly HTMLCanvasElement[],
  drawings: readonly SheetDrawing[],
): Promise<DrawnFigureSheet> {
  const back = drawings.find(({ index, isOut }) => index === BACK && !isOut);
  const performer = performerIn(
    mouths,
    back && asTall(back.picture, 1 / back.scale),
  );
  const { sheet, sure } = performer;
  return { sheet, sure, drawings: await drawingsOf(drawings, performer) };
}

/** The pictures of a character that is about to be saved, as `figureOfSaved`
 *  reads them: what is shown is what opens the next time. */
export function drawingsToSave({
  frames,
  bottom,
  actions,
  leftOut = [],
}: Pick<SaveRequest, "frames" | "bottom" | "actions" | "leftOut">): Drawings {
  const sizes = bottom?.sizes.map((size, i) =>
    leftOut.includes(LOWER + i) ? null : size,
  );
  const lower = bottom && sizes && { ...bottom, sizes };
  /** Drawing `index` of those below the upper row. */
  const drawn = (index: number): CharacterAction | null => {
    if (index >= SQUARES) return actions?.[index - SQUARES] ?? null;
    const size = bottom?.sizes[index - LOWER] ?? null;
    return size === null ? null : { size, picture: bottom!.picture };
  };
  const unless = (index: number, isOut: boolean) =>
    Promise.resolve(leftOut.includes(index) === isOut ? drawn(index) : null);
  return {
    picturesOf: () =>
      Promise.resolve({ frames, ...(lower && { bottom: lower }) }),
    actionOf: (_id, i) => unless(SQUARES + i, false),
    leftOutOf: (_id, index) => unless(index, true),
  };
}

/** So many of the drawings say how a figure is cut out: a skeleton needs no
 *  more of them. */
export const SHAPE_DRAWINGS = BACK + 1;
/** With so many the one of a step is among them. */
export const WALK_DRAWINGS = STEP + 1;

/** The figure of a saved character with all of its drawings, or the first
 *  `most` of them. `leftOut`: those
 *  that are to be left out in place of the ones that are now. Rejects when it
 *  is gone or cannot be read. */
export async function figureOfSaved(
  library: Drawings,
  id: string,
  leftOut?: readonly number[],
  most: number = POSE_NAMES.length,
): Promise<DrawnFigureSheet> {
  const { frames, bottom } = await library.picturesOf(id);
  const upper = await cutOut(frames, sheetCells);
  const taken = bottom ? await cutOut(bottom.picture, sheetCells) : [];
  const drawings: SheetDrawing[] = upper.map((picture, index) => ({
    ...{ index, picture, scale: 1 },
  }));
  const add = (
    index: number,
    picture: HTMLCanvasElement,
    size: number,
    isOutNow: boolean,
  ): void => {
    const isOut = leftOut?.includes(index) ?? isOutNow;
    const scale = 1 / (index < SQUARES ? size : ACTION_SCALE * size);
    drawings.push({ index, picture, scale, isOut });
  };
  // One after the other: each that is decoded costs memory.
  for (let index = LOWER; index < most; index++) {
    const size = bottom?.sizes[index - LOWER] ?? null;
    const own = taken[index - LOWER];
    if (size !== null && own !== undefined) {
      add(index, own, size, false);
      continue;
    }
    const action =
      index < SQUARES ? null : await library.actionOf(id, index - SQUARES);
    const one = action ?? (await library.leftOutOf(id, index));
    if (one === null) continue;
    const [picture] = await cutOut(one.picture, (w, h) =>
      index < SQUARES
        ? [sheetCells(w, h)[index - LOWER]!]
        : [{ x: 0, y: 0, w, h }],
    );
    add(index, picture!, one.size, action === null);
  }
  return figureOf(upper.slice(0, 3), drawings);
}
