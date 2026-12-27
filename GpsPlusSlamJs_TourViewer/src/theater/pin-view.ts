/**
 * What the page says and offers while a figure is put elsewhere by hand:
 * words for the dock, and the few things to do at a pin.
 *
 * Sidecar: `pin-view.ts.md`.
 */

import { called, calledFirst } from "./actor-words";
import { keptTakes, type TheaterScene } from "../theater-document";
import type { PageRootState } from "./page-slice";
import { isStray, pinAt, pinsOf } from "./pin-edit";
import type { FlowState } from "./theater-session-slice";
import { clock } from "./timeline";

/** The takes are open: figures can be changed. */
export const OPEN: readonly FlowState[] = ["choosing", "takes"];
/** From here a touch opens them. */
const CAN_OPEN: readonly FlowState[] = ["ready", "retake", "kept"];

/** Also of one that was taken out: its takes are in the bin, and an undo is
 *  about it. */
export const nameOf = (
  { actors, removed = [] }: TheaterScene,
  actorId: string | null,
): string =>
  [...actors, ...removed].find((actor) => actor.actorId === actorId)?.name ??
  "";

const isActing = (scene: TheaterScene, actorId: string): boolean =>
  keptTakes(scene).some((take) => take.actorId === actorId);

/** Whether a figure may be touched: nothing is recorded, counted, written, only
 *  shown or waits for a decision. */
export function canTouch({ theater, page }: PageRootState): boolean {
  const { state, isPurging } = theater.session;
  const isFree = OPEN.includes(state) || CAN_OPEN.includes(state);
  return isFree && !isPurging && page.busy === null && !page.isTidying;
}

/** Why no figure may be touched, for the log; `null` where one may. */
export function refusalOf(s: PageRootState): string | null {
  if (canTouch(s)) return null;
  const { state, isPurging } = s.theater.session;
  return s.page.busy ?? (isPurging ? "deleting" : state);
}

/** What comes first where a figure waits for it. */
const FIRST: Partial<Record<FlowState, string>> = {
  recovering: "Decide about the take first",
  reviewing: "Keep the take first",
  exported: "Tap Done first",
};

/** What is said to a finger that met the figure of `actorId` where it may not
 *  be touched; `null` where there is nothing to do about it. */
export function waitWords(
  { theater: { document, session }, page }: PageRootState,
  actorId: string,
): string | null {
  const status = page.takes[document.draft?.takeId ?? ""];
  const isLost = status === "missing" || status === "voiceless";
  const first =
    session.state === "reviewing" && isLost
      ? "Tap Retake first"
      : FIRST[session.state];
  if (first === undefined) return null;
  return `${first}, then you can move ${called(nameOf(document.scene, actorId))}.`;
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

/** The second of the scene from which on the figure of `actorId` is on;
 *  infinite when it has no take. */
export const firstOnS = (scene: TheaterScene, actorId: string): number =>
  Math.min(
    ...keptTakes(scene)
      .filter((take) => take.actorId === actorId)
      .map((take) => take.startS),
  );

const isOn = (scene: TheaterScene, actorId: string, headS: number): boolean =>
  firstOnS(scene, actorId) <= headS;

/** What a tap on the name of `actorId` does: a new one is played, and one who
 *  has a take is taken at hand first, where the takes are changed. Whoever is
 *  at hand is played by the next tap. */
export function nameTapOf(
  s: PageRootState,
  actorId: string,
): "add" | "play" | "select" {
  const { document, session } = s.theater;
  if (!isActing(document.scene, actorId)) return "add";
  const heldId = selectedOf(s);
  const isAsked = session.state === "choosing" && heldId === null;
  const isOpen = OPEN.includes(session.state) && canTouch(s);
  return isOpen && !isAsked && heldId !== actorId ? "select" : "play";
}

/** What the dock says while the figure of `actorId` is selected. */
export function hintOf(
  { theater, page }: PageRootState,
  actorId: string,
  headS: number,
  isPlaying: boolean,
): string {
  const { scene } = theater.document;
  const name = nameOf(scene, actorId);
  // The bubble says it.
  if (isPlaying || page.pinAsk !== null) return "";
  if (page.note !== null) return page.note;
  if (!isOn(scene, actorId, headS)) {
    return `${calledFirst(name)} is not on yet at ${clock(headS)}.`;
  }
  const spot = pinAt(scene, actorId, headS);
  if (spot !== null) {
    return isStray(spot)
      ? "This pin is from a take that is gone. Drag anywhere to set a new one here."
      : `Drag anywhere to move this pin. Two fingers turn and size ${called(name)}.`;
  }
  return headS === 0 && pinsOf(scene, actorId).length === 0
    ? `Drag anywhere to move ${called(name)}. Two fingers turn and size it. Or play, and stop where it is in the wrong place.`
    : `Drag anywhere to put ${called(name)} where it belongs at ${clock(headS)}.`;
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
