/**
 * The character-sheet cut as one pipeline on a decoded picture: background,
 * poses, alignment, checks, and the steady-body variant of the talking
 * frames. Synchronous and DOM-free; the Worker (`character-cut.worker.ts`)
 * runs it off the page and reports each phase as it starts and ends.
 *
 * @see sheet-analyze.ts.md
 */

import type { SheetBox } from "../theater/carried-skeleton.js";
import type { CutSettings } from "./cut-settings.js";
import type { RgbaImage } from "./rgba-image.js";
import { isBackTheWrongWay } from "./back-check.js";
import {
  alignFrames,
  type ActionPoses,
  type BottomRow,
} from "./sheet-align.js";
import { checkFrames, steadyBody, type FrameCheck } from "./sheet-check.js";
import { cutBackground } from "gps-plus-slam-app-framework/utils/cut-background";
import {
  countError,
  CutError,
  findFigures,
  type CutPhase,
  type Figures,
} from "./sheet-cut.js";
import { sheetGrid } from "./sheet-grid.js";

/** The phases in order, with the words the page shows while each runs. */
export const CUT_PHASES: readonly { id: CutPhase; label: string }[] = [
  { id: "read", label: "Reading the picture" },
  { id: "background", label: "Removing the background" },
  { id: "poses", label: "Finding the poses" },
  { id: "align", label: "Lining them up on one ground line" },
  { id: "check", label: "Checking the talking poses" },
];

export type PhaseState = "running" | "done" | "failed";

export type PhaseListener = (
  phase: CutPhase,
  state: PhaseState,
  note?: string,
) => void;

export interface SheetAnalysis {
  /** Idle, talk-a, talk-b, beckon, as drawn. */
  readonly frames: readonly RgbaImage[];
  /** The same four with the steady body in the talking frames. */
  readonly steadyFrames: readonly RgbaImage[];
  readonly check: FrameCheck;
  readonly mode: "alpha" | "white";
  /** Where the first drawing is in the picture: with another cut of it the
   *  same spot of the figure can be found again. */
  readonly first: SheetBox;
  readonly gaps: readonly number[];
  readonly size: { readonly w: number; readonly h: number };
  /** Loose specks the island filter cleaned away (0 for a transparent
   *  picture), for the "Adjust the cut" status line. */
  readonly specks: number;
  /** The lower row, when the sheet has one. */
  readonly bottom?: BottomRow & {
    /** What the figure holds is probably in the wrong hand in the drawing
     *  from behind. */
    readonly isBackTheWrongWay: boolean;
  };
  /** The eight drawings below it, when the sheet has 16. */
  readonly actions?: ActionPoses;
}

/** Refuses a picture too big for the device or too small for four poses. */
export function checkPictureSize(w: number, h: number, s: CutSettings): void {
  if (w * h > s.maxPixels) {
    throw new CutError(
      "read",
      "too-big",
      "This picture is too big to cut on this device.",
      { w, h },
    );
  }
  if (w < 240 || h < 120) {
    throw new CutError(
      "read",
      "too-small",
      "This picture is too small to hold four poses.",
      { w, h },
    );
  }
}

function phase<T>(
  id: CutPhase,
  listener: PhaseListener,
  run: () => T,
  note: (result: T) => string,
): T {
  listener(id, "running");
  try {
    const result = run();
    listener(id, "done", note(result));
    return result;
  } catch (err) {
    listener(id, "failed", err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/** The drawings of the sheet: 16 in a grid, or one row or two of four. Throws
 *  `CutError` for any other. */
function drawingsIn(
  alpha: Uint8Array,
  w: number,
  h: number,
  s: CutSettings,
): Pick<Figures, "runs" | "gaps" | "owner" | "rows"> {
  // First: by the shapes, 16 drawings are eight that are twice as tall.
  const grid = sheetGrid(alpha, w, h, s);
  if (grid !== null) return { ...grid, gaps: [] };
  const f = findFigures(alpha, w, h, s);
  const isWhole =
    f.rows === undefined ? f.runs.length === 4 : f.rows.every((n) => n === 4);
  if (!isWhole) {
    throw countError(f, w, h);
  }
  return f;
}

/** Cuts `img` into the four aligned frames and checks them. Throws
 *  `CutError` (with the phase that refused) for any picture it cannot
 *  cut. The "read" phase is the decoder's, so it is not reported here. */
export function analyzeSheet(
  img: RgbaImage,
  s: CutSettings,
  listener: PhaseListener = () => {},
): SheetAnalysis {
  const { width: w, height: h } = img;
  checkPictureSize(w, h, s);
  const cut = phase(
    "background",
    listener,
    () => cutBackground(img, s),
    (c) =>
      c.mode === "alpha"
        ? "it was already transparent"
        : "flat background cut away",
  );
  const found = phase(
    "poses",
    listener,
    () => drawingsIn(cut.alpha, w, h, s),
    (f) =>
      f.runs.length === 16
        ? "four rows of four"
        : f.rows !== undefined
          ? "two rows of four"
          : f.owner === undefined
            ? `gaps of ${f.gaps.join(", ")} px`
            : "four separate shapes that share columns",
  );
  const aligned = phase(
    "align",
    listener,
    () => alignFrames(cut, w, h, found.runs, s, found.owner),
    ({ bottom, actions }) =>
      `${bottom ? 8 : 4} frames of ${s.cellW} x ${s.cellH}` +
      (actions ? `, 8 of ${s.cellW} x ${s.cellW}` : ""),
  );
  const { bottom, actions } = aligned;
  const { x0, x1, y0, y1 } = found.runs[0]!;
  const check = phase(
    "check",
    listener,
    () => checkFrames(aligned.frames, s),
    (c) => (c.jitter ? "the body moves while talking" : "the body stays still"),
  );
  return {
    frames: aligned.frames,
    steadyFrames: steadyBody(aligned.frames, check, s),
    check,
    mode: cut.mode,
    first: { x0, x1, y0, y1 },
    gaps: found.gaps,
    size: { w, h },
    specks: cut.specks,
    ...(bottom && {
      bottom: {
        ...bottom,
        isBackTheWrongWay: isBackTheWrongWay(
          aligned.frames[0]!,
          bottom.frames[0]!,
        ),
      },
    }),
    ...(actions && { actions }),
  };
}
