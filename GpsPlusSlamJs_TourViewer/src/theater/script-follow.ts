/**
 * Where the page of a script stands: at the line at hand, except while a
 * finger reads ahead. Seconds come in.
 *
 * Sidecar: `script-follow.ts.md`.
 */

import { roleOf, untilOwn, type ScriptRun } from "./script-turns";

/** So long after the finger the page goes back to the line at hand. */
export const REST_S = 2;
/** How long the page takes to a new line. */
export const GLIDE_S = 0.5;
/** It sets off so long before the own turn: a slow phone is late by a picture
 *  or two, and the page has to rest by then. */
export const LEAD_S = GLIDE_S + 0.1;

/** The line that belongs at the reading height. Before the own turn the page
 *  sets off early, so that it stands still when the turn is there. */
export function lineAt(run: ScriptRun, now: number): number {
  const untilS = untilOwn(run, now);
  const isNext = roleOf(run, run.at + 1) === "own";
  return untilS !== null && untilS <= LEAD_S && isNext ? run.at + 1 : run.at;
}

interface Follow {
  readonly isHeld: boolean;
  readonly isMoved: boolean;
  readonly freeUntilS: number;
}

/** Nobody touches the page: it follows the play. */
export const FOLLOWING: Follow = {
  ...{ isHeld: false, isMoved: false, freeUntilS: 0 },
};

/** `drift`: the page moved, and not by itself: a finger, what it set going, or
 *  a wheel. `turn`: the own turn has come. */
export function follow(
  state: Follow,
  type: "touch" | "lift" | "drift" | "turn",
  now: number,
): Follow {
  switch (type) {
    case "touch":
      return { ...state, isHeld: true, isMoved: false };
    case "drift":
      return { ...state, isMoved: true, freeUntilS: now + REST_S };
    case "lift":
      // A tap that moved nothing keeps nothing waiting.
      return {
        ...{ ...state, isHeld: false },
        freeUntilS: state.isMoved ? now + REST_S : state.freeUntilS,
      };
    case "turn":
      return FOLLOWING;
  }
}

/** Whether the page belongs to the finger now. */
export const isFree = ({ isHeld, freeUntilS }: Follow, now: number): boolean =>
  isHeld || now < freeUntilS;
