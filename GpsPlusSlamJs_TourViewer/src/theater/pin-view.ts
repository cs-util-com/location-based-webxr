/**
 * What the page says and offers while a figure is put elsewhere by hand:
 * words for the dock, and the few things to do at a pin.
 *
 * Sidecar: `pin-view.ts.md`.
 */

import { keptTakes, type TheaterScene } from "../theater-document";
import type { PageRootState } from "./page-slice";
import { isStray, pinAt, pinsOf } from "./pin-edit";
import type { FlowState } from "./theater-session-slice";
import { clock } from "./timeline";

/** The takes are open: figures can be changed. */
export const OPEN: readonly FlowState[] = ["choosing", "takes"];
/** From here a touch opens them. */
const CAN_OPEN: readonly FlowState[] = ["ready", "retake", "kept"];

export const nameOf = (
  { actors }: TheaterScene,
  actorId: string | null,
): string => actors.find((actor) => actor.actorId === actorId)?.name ?? "";

const isActing = (scene: TheaterScene, actorId: string): boolean =>
  keptTakes(scene).some((take) => take.actorId === actorId);

/** Whether a figure may be touched: nothing is recorded, counted, written or
 *  waits for a decision. */
export function canTouch({ theater, page }: PageRootState): boolean {
  const { state, isPurging } = theater.session;
  const isFree = OPEN.includes(state) || CAN_OPEN.includes(state);
  return isFree && !isPurging && page.busy === null;
}

/** The actor whose figure is changed by hand now; `null` for nobody. */
export function selectedOf(s: PageRootState): string | null {
  const { document, session } = s.theater;
  const { selectedId } = s.page;
  if (selectedId === null || !OPEN.includes(session.state)) return null;
  if (!canTouch(s) || !isActing(document.scene, selectedId)) return null;
  return selectedId;
}

/** The actor whose sheet is open; `null` for none. */
export const sheetOf = (s: PageRootState): string | null =>
  s.page.hasSheet ? selectedOf(s) : null;

/** Whether the figure of `actorId` has come on by `headS`. */
const isOn = (scene: TheaterScene, actorId: string, headS: number): boolean =>
  keptTakes(scene).some(
    (take) => take.actorId === actorId && take.startS <= headS,
  );

/** What the dock says while the figure of `actorId` is selected. */
export function hintOf(
  { theater, page }: PageRootState,
  actorId: string,
  headS: number,
  isPlaying: boolean,
): string {
  const { scene } = theater.document;
  const the = `the ${nameOf(scene, actorId)}`;
  // The bubble says it.
  if (isPlaying || page.pinAsk !== null) return "";
  if (page.note !== null) return page.note;
  if (!isOn(scene, actorId, headS)) {
    return `The ${nameOf(scene, actorId)} is not on yet at ${clock(headS)}.`;
  }
  const spot = pinAt(scene, actorId, headS);
  if (spot !== null) {
    if (isStray(spot)) {
      return `This pin is from a take that is gone. Drag ${the} to set a new one here.`;
    }
    return `Drag ${the} to move this pin. Two fingers turn and size it.`;
  }
  return headS === 0 && pinsOf(scene, actorId).length === 0
    ? `Play, and stop where ${the} is in the wrong place. Or drag it now.`
    : `Drag ${the} to where it belongs at ${clock(headS)}.`;
}

/** Another actor, to be looked at. */
interface Someone {
  readonly actorId: string;
  readonly name: string;
}

/** What grows out of the play head. */
export type BubbleView =
  /** No pin yet: it only offers to become one. */
  | { readonly is: "free" }
  | {
      readonly is: "pin";
      /** Who is looked at. */
      readonly looksAt: string | null;
      /** There is somebody to look at. */
      readonly canLook: boolean;
      readonly isTilted: boolean;
    }
  | {
      readonly is: "look";
      readonly name: string;
      readonly others: readonly Someone[];
    }
  | { readonly is: "tilt" };

export function bubbleView(
  s: PageRootState,
  headS: number,
  isPlaying: boolean,
): BubbleView | null {
  const actorId = selectedOf(s);
  const { scene } = s.theater.document;
  const isElsewhere = isPlaying || s.page.hasSheet;
  if (actorId === null || isElsewhere || !isOn(scene, actorId, headS)) {
    return null;
  }
  const spot = pinAt(scene, actorId, headS);
  if (spot === null) return { is: "free" };
  const others = scene.actors
    .filter((one) => one.actorId !== actorId && isActing(scene, one.actorId))
    .map((one) => ({ actorId: one.actorId, name: one.name }));
  const { pinAsk } = s.page;
  if (pinAsk === "tilt") return { is: "tilt" };
  if (pinAsk === "look") {
    return { is: "look", name: nameOf(scene, actorId), others };
  }
  const { lookAt, nod, roll } = spot.pin;
  return {
    is: "pin",
    looksAt: lookAt === null ? null : nameOf(scene, lookAt),
    canLook: others.length > 0 || lookAt !== null,
    isTilted: nod !== 0 || roll !== 0,
  };
}
