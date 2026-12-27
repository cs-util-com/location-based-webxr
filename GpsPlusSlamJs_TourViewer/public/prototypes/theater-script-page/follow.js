// Where the page of the script stands: at the line at hand, except while a
// finger reads ahead. Pure; seconds come in.
import { nextOf, untilOwn } from "../theater-record-with-text/turns.js";

/** So long after the finger the page goes back to the line at hand. */
export const REST_S = 2;
/** How long the page takes to a new line. */
export const GLIDE_S = 0.5;
/** It sets off so long before the own turn: a slow phone is late by a picture
 *  or two, and the page has to rest by then. */
export const LEAD_S = GLIDE_S + 0.1;

/** The line that belongs at the reading height. Before the own turn the page
 *  sets off early, so that it stands still when the turn is there. */
export function lineAt(run, now) {
  const untilS = untilOwn(run, now);
  return untilS !== null && untilS <= LEAD_S && nextOf(run)?.who === run.who ? run.at + 1 : run.at;
}

/** Nobody touches the page: it follows the play. */
export const FOLLOWING = Object.freeze({ isHeld: false, isMoved: false, freeUntilS: -Infinity });

/**
 * @param {{ type: "touch"|"lift"|"drift"|"turn", now: number }} what `drift`:
 *   the page moved, and not by itself: a finger, what it set going, or a wheel;
 *   `turn`: the own turn has come
 */
export function follow(state, { type, now }) {
  switch (type) {
    case "touch":
      return { ...state, isHeld: true, isMoved: false };
    case "drift":
      return { ...state, isMoved: true, freeUntilS: now + REST_S };
    case "lift":
      // A tap that moved nothing keeps nothing waiting.
      return { ...state, isHeld: false, freeUntilS: state.isMoved ? now + REST_S : state.freeUntilS };
    case "turn":
      return FOLLOWING;
    default:
      return state;
  }
}

/** Whether the page belongs to the finger now. */
export const isFree = ({ isHeld, freeUntilS }, now) => isHeld || now < freeUntilS;
