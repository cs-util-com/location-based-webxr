/**
 * Which figure a finger on the picture means.
 *
 * Sidecar: `figure-pick.ts.md`.
 */

import {
  metresPerPxAtOneM,
  projectToScreen,
  wayThrough,
  type ArView,
} from "../ar-edit/ar-view";
import type { ScreenPoint, WorldPoint } from "../editor3d/gizmo-maths";
import type { PlacedFigure } from "./figure-place";

/** A figure on the stage. */
export interface StandingFigure {
  readonly actorId: string;
  readonly feet: PlacedFigure["feet"];
  /** As tall as it is seen, metres. */
  readonly tallM: number;
  /** It is broad for its height. */
  readonly isStout: boolean;
}

/** Half its width, part of its height. */
const HALF = { stout: 0.42, slim: 0.2 } as const;
/** A finger this near to the middle of a figure means it, however small it
 *  is, px: a target of 56 px. */
const NEAR_PX = 28;
/** And this near to the edge of a large one, px. */
const AIR_PX = 6;
/** Nothing is seen nearer to the eye, metres. */
const LEAST_M = 0.1;

/** Half the width of a figure, metres. */
export const halfWidthOf = ({
  tallM,
  isStout,
}: Pick<StandingFigure, "tallM" | "isStout">): number =>
  tallM * (isStout ? HALF.stout : HALF.slim);

const dot = (a: WorldPoint, b: WorldPoint): number =>
  a.x * b.x + a.y * b.y + a.z * b.z;

/** How the way from the eye through the finger passes the upright line of a
 *  figure: how near it comes, and how far ahead that is, metres. */
function pass(
  view: ArView,
  way: WorldPoint,
  { feet: [x, y, z], tallM }: StandingFigure,
): { readonly besideM: number; readonly aheadM: number } {
  const { eye } = view;
  const foot = { x: x - eye.x, y: y - eye.y, z: z - eye.z };
  const onLine = (upM: number): number => Math.min(tallM, Math.max(0, upM));
  // Where two lines are nearest to each other, held to the figure's height
  // and to what lies ahead.
  const steep = 1 - way.y * way.y;
  const upM =
    steep < 1e-9 ? 0 : onLine((way.y * dot(foot, way) - foot.y) / steep);
  const aheadM = Math.max(LEAST_M, dot({ ...foot, y: foot.y + upM }, way));
  const nearest = onLine(way.y * aheadM - foot.y);
  const besideM = Math.hypot(
    foot.x - way.x * aheadM,
    foot.y + nearest - way.y * aheadM,
    foot.z - way.z * aheadM,
  );
  return { besideM, aheadM };
}

/** Whether any of a figure is ahead of the phone. */
const isAhead = (
  view: ArView,
  { feet: [x, y, z], tallM }: StandingFigure,
): boolean =>
  [0, tallM].some((up) => projectToScreen(view, { x, y: y + up, z }) !== null);

/** Those that a finger at `at` may mean, the one that is seen smallest first,
 *  for a large one is easy to hit beside it. A figure that reaches out of the
 *  picture or behind the phone is meant wherever it is seen. */
export function figuresAt(
  view: ArView,
  figures: readonly StandingFigure[],
  at: ScreenPoint,
): string[] {
  const way = wayThrough(view, at);
  const perPx = metresPerPxAtOneM(view);
  return figures
    .filter((figure) => isAhead(view, figure))
    .map((figure) => {
      const { besideM, aheadM } = pass(view, way, figure);
      const pxM = perPx * aheadM;
      const reachM = Math.max(
        NEAR_PX * pxM,
        halfWidthOf(figure) + AIR_PX * pxM,
      );
      return {
        actorId: figure.actorId,
        seen: figure.tallM / aheadM,
        isMeant: besideM <= reachM,
      };
    })
    .filter(({ isMeant }) => isMeant)
    .sort((a, b) => a.seen - b.seen)
    .map(({ actorId }) => actorId);
}

/** Whom of those `meant` a tap takes: the one after `heldId`, so that a
 *  further tap at the same place gets to everybody who stands there. `null`
 *  for nobody. */
export const nextOf = (
  meant: readonly string[],
  heldId: string | null,
): string | null =>
  meant[(meant.indexOf(heldId ?? "") + 1) % meant.length] ?? null;
