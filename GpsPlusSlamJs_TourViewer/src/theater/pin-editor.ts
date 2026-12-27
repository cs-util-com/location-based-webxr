/**
 * Puts figures elsewhere by hand: what the fingers in the room or at a pin do
 * to the pins of a take. What a hand still changes is only shown; each change
 * is one step of the scene, and saved, when the hand lets go.
 *
 * Sidecar: `pin-editor.ts.md`.
 */

import { called, calledFirst } from "./actor-words";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  theaterDocumentActions,
  type SceneStep,
  type TheaterDocumentState,
} from "../theater-document";
import type { Edit } from "./actor-path";
import type { ArEditKind } from "../ar-edit/ar-gesture";
import { headingOf, type PlacedFigure } from "./figure-place";
import { nextOf } from "./figure-pick";
import { pageActions, type PageRootState, type PinAsk } from "./page-slice";
import {
  isStray,
  knobOf,
  looksLike,
  lookingAt,
  momentOf,
  movedTo,
  pinAt,
  pinsOf,
  sized,
  tilted,
  tiltOf,
  turnedBy,
  type Knob,
  type PinSpot,
  type PinValues,
} from "./pin-edit";
import {
  canTouch,
  firstOnS,
  nameOf,
  OPEN,
  selectedOf,
  sheetOf,
} from "./pin-view";
import type { ScenePlayer } from "./scene-player";
import type { TheaterLog } from "./theater-log";
import type { FlowEvent } from "./theater-session-slice";
import { clock } from "./timeline";
import type { StripDot } from "./timeline-strip";

interface EditorOptions {
  readonly state: () => PageRootState;
  readonly dispatch: (action: UnknownAction) => void;
  /** One event of the flow. */
  readonly step: (event: FlowEvent) => boolean;
  /** `null` before the first start of AR. */
  readonly player: () => ScenePlayer | null;
  /** The scene was changed: it has to be written. */
  readonly changed: () => void;
  readonly log: Pick<TheaterLog, "add">;
}

/** What a hand has made of the figure at hand so far. */
export type HandChange =
  | { readonly is: "move" | "lift"; readonly feet: PlacedFigure["feet"] }
  /** So many times as large as it was. */
  | { readonly is: "size"; readonly times: number }
  /** Radians to the left. */
  | { readonly is: "turn"; readonly left: number };

export interface PinEditor {
  /** A finger met one of these, `figuresAt`, or nobody. One after the other
   *  comes to hand, each time that the same ones are met. */
  tap(meant: readonly string[]): void;
  /** Its name was tapped: takes the figure of `actorId` at hand, at the first
   *  moment at which it is on when it is not on yet. */
  callUp(actorId: string): void;
  /** Stands still for a hand on the figure there is; `false` where nobody is
   *  at hand or nothing plays. */
  stop(): boolean;
  /** Shows what the hand makes of the figure at hand. */
  show(change: HandChange): void;
  /** The hand has let go: what was shown is made. `isFar`: the finger pointed
   *  too far away at the end. */
  drop(isFar?: boolean): void;
  /** Nothing was meant, or it came to nothing: `isFar` says why. */
  cancel(isFar?: boolean): void;
  /** The figure at hand holds its head as the knob says. */
  tilt(knob: Knob): void;
  /** The knob was let go. */
  tilted(): void;
  /** Where the knob is for the pin at the play head. */
  knob(): Knob;
  /** Pins the figure as it stands. */
  pinHere(): void;
  /** Asks about the pin, or no more. */
  ask(what: PinAsk | null): void;
  /** The figure at hand looks at this one from here on; `null`: at nobody. */
  lookAt(actorId: string | null): void;
  remove(): void;
  /** Goes to a pin and takes its figure at hand. */
  goTo(dot: Pick<StripDot, "actorId" | "sceneS">): void;
  /** Nobody is at hand any more. */
  letGo(): void;
  /** The scene was paused by hand: goes on to a pin right beside the play
   *  head, and takes the only figure there is at hand. */
  paused(): void;
  /** The play head moves on: what was asked and said is over. */
  moved(): void;
  /** Goes to where `step` changed a pin, which was undone or done again. */
  went(step: SceneStep, how: "undone" | "redone"): void;
  /** Fingers in the room change a figure. */
  isHeld(): boolean;
}

/** Pausing this near to a pin means the pin, seconds. */
const PIN_NEAR_S = 0.3;

/** A change that is not made yet. */
interface Hold {
  readonly is: ArEditKind | "tilt";
  readonly actorId: string;
  readonly edit: Edit;
  values: PinValues | null;
}

const HELD = {
  lift: "height",
  size: "size",
  turn: "turn",
  tilt: "head's tilt",
};

/** The pin that `change` makes of how the figure stands. */
function valuesOf(standing: Edit["standing"], change: HandChange): PinValues {
  if (change.is === "size") return sized(standing, change.times);
  if (change.is === "turn") return turnedBy(standing, change.left);
  return movedTo(standing, change.feet);
}

export function createPinEditor({
  state,
  dispatch,
  step,
  player,
  changed,
  log,
}: EditorOptions): PinEditor {
  const { pinSet, pinRemoved } = theaterDocumentActions;
  const { figureSelected, pinAsked, noted, begun } = pageActions;
  let hold: Hold | null = null;

  const document = (): TheaterDocumentState => state().theater.document;
  const theName = (actorId: string): string =>
    called(nameOf(document().scene, actorId));
  const headS = (): number => player()?.headS() ?? 0;

  function select(actorId: string | null): void {
    const { selectedId, pinAsk, note } = state().page;
    if (selectedId === actorId && pinAsk === null && note === null) return;
    dispatch(figureSelected(actorId));
  }

  /** Stands still, at the pin of `actorId` when one is right here. */
  function pauseAt(actorId: string | null): void {
    const on = player();
    if (actorId === null || on === null || !on.isPlaying()) return;
    on.pause();
    const near = pinAt(document().scene, actorId, on.headS(), PIN_NEAR_S);
    if (near !== null) on.seek(near.sceneS);
  }

  /** Takes the figure at hand; `false` when the flow has no time for that. */
  function take(actorId: string): boolean {
    if (!canTouch(state())) return false;
    dispatch(begun(null));
    const { session } = state().theater;
    if (!OPEN.includes(session.state)) step({ type: "open" });
    else if (session.pickedId !== null) step({ type: "back", pick: true });
    pauseAt(actorId);
    select(actorId);
    return selectedOf(state()) === actorId;
  }

  const setting = ({ takeId, atS, standing }: Edit, values: PinValues) =>
    pinSet({ takeId, pin: { ...values, atS }, around: standing.around });

  /** The change is made: one step, written at once. */
  function make(action: UnknownAction, sceneS: number, words: string): void {
    const before = document();
    dispatch(action);
    player()?.preview(null);
    if (document() === before) return;
    log.add("pin changed", { words, sceneS });
    changed();
    // On its way to a next take the figure was changed where that begins.
    player()?.seek(sceneS);
    dispatch(noted(words));
  }

  /** Changes the figure at hand at once. */
  function change(
    by: (standing: Edit["standing"]) => PinValues,
    words: (at: string) => string,
  ): void {
    const actorId = selectedOf(state());
    const edit = actorId === null ? null : player()?.editAt(actorId);
    if (!edit) return;
    const { sceneS, standing } = edit;
    make(setting(edit, by(standing)), sceneS, words(clock(sceneS)));
  }

  function begin(is: Hold["is"]): boolean {
    drop();
    const actorId = selectedOf(state());
    const edit = actorId === null ? null : player()?.editAt(actorId);
    if (actorId === null || !edit) return false;
    hold = { is, actorId, edit, values: null };
    return true;
  }

  /** Shows what would become of it. A hand never rests, and each change makes
   *  the whole way anew. */
  function tryOut(on: Hold, values: PinValues): void {
    if (on.values !== null && looksLike(on.values, values)) return;
    on.values = values;
    player()?.preview(setting(on.edit, values));
  }

  function movedWords({ actorId, edit }: Hold): string {
    const { scene } = document();
    const at = clock(edit.sceneS);
    const spot = pinAt(scene, actorId, edit.sceneS);
    if (spot !== null) {
      return isStray(spot)
        ? `Pinned at ${at}, in place of the pin from a take that is gone.`
        : `Moved the pin at ${at}.`;
    }
    const others = pinsOf(scene, actorId);
    if (others.length === 0)
      return `Pinned. The whole path of ${theName(actorId)} moved along.`;
    // Between two takes there is no way from pin to pin.
    const isAlone = others.every(({ takeId }) => takeId !== edit.takeId);
    return isAlone
      ? `Pinned at ${at}.`
      : `Pinned at ${at}. From pin to pin it goes by itself.`;
  }

  /** The hand lets go: what it changed is made. */
  function drop(isFar = false): void {
    const on = hold;
    hold = null;
    if (on === null) return;
    const { edit, values, is } = on;
    if (values === null) {
      player()?.preview(null);
      return;
    }
    const words =
      is === "move"
        ? movedWords(on) +
          (isFar ? " Your finger was too far away at the end." : "")
        : `The ${HELD[is]} is held by the pin at ${clock(edit.sceneS)}.`;
    make(setting(edit, values), edit.sceneS, words);
  }

  function cancel(isFar = false): void {
    const on = hold;
    hold = null;
    if (on === null) return;
    player()?.preview(null);
    if (!isFar) return;
    const name = nameOf(document().scene, on.actorId);
    dispatch(noted(`That is too far away. ${calledFirst(name)} stays here.`));
  }

  /** The open sheet becomes that of `actorId`, who is heard next. */
  function turnSheet(actorId: string | null): void {
    if (actorId === null || actorId === sheetOf(state())) return;
    dispatch(begun(null));
    select(actorId);
    player()?.play();
  }

  /** How a figure that was just taken is moved, and what the same tap does
   *  next. */
  const takenWords = (actorId: string, next: string): string =>
    `Drag anywhere to move ${theName(actorId)}. ${next}`;

  /** Whether the face of the figure at hand is seen. */
  function isFacing(): boolean {
    const actorId = selectedOf(state());
    const one = player()
      ?.shown()
      .find((shown) => shown.actorId === actorId);
    const viewer = player()?.viewer();
    if (!one || !viewer) return true;
    const { feet, head } = one.placed;
    const heading = headingOf(head);
    const [x, , z] = viewer.position;
    const ahead = -Math.sin(heading) * (x - feet[0]);
    return ahead - Math.cos(heading) * (z - feet[2]) >= 0;
  }

  /** The pin of the figure at hand at the play head. */
  function spotHere(): PinSpot | null {
    const actorId = selectedOf(state());
    return actorId === null ? null : pinAt(document().scene, actorId, headS());
  }

  function lookAt(target: string | null): void {
    if (selectedOf(state()) === null) return;
    dispatch(pinAsked(null));
    change(
      (standing) => lookingAt(standing, target),
      () =>
        target === null
          ? "Looks where you looked while acting."
          : `Looks at ${theName(target)} from here to the next pin.`,
    );
  }

  /** Whom the figure at hand should look at; `null` for nobody after all. */
  function answer(target: string | null): void {
    if (target === null) dispatch(pinAsked(null));
    else if (target !== selectedOf(state())) lookAt(target);
  }

  return {
    tap(meant) {
      if (!canTouch(state())) return;
      const heldId = selectedOf(state());
      const actorId = nextOf(meant, heldId);
      if (sheetOf(state()) !== null) turnSheet(actorId);
      else if (state().page.pinAsk === "look") answer(actorId);
      else if (actorId !== null) {
        if (!take(actorId) || meant.length < 2) return;
        const next = "Tap again for the next one who stands here.";
        dispatch(noted(takenWords(actorId, next)));
      } else if (player()?.isPlaying()) pauseAt(heldId);
      else select(null);
    },
    callUp(actorId) {
      if (!take(actorId)) return;
      const onS = firstOnS(document().scene, actorId);
      if (headS() < onS) player()?.seek(onS);
      const next = "Tap the name again to play it.";
      dispatch(noted(takenWords(actorId, next)));
    },
    stop() {
      const heldId = selectedOf(state());
      if (heldId === null || !player()?.isPlaying()) return false;
      pauseAt(heldId);
      return true;
    },
    show(to) {
      if (hold?.is !== to.is) {
        // Behind an open sheet nothing is moved by accident.
        if (sheetOf(state()) !== null || !begin(to.is)) return;
        dispatch(begun(null));
        select(selectedOf(state()));
      }
      tryOut(hold!, valuesOf(hold!.edit.standing, to));
    },
    drop,
    cancel,
    tilt(knob) {
      if (hold === null && !begin("tilt")) return;
      const { nod, roll } = tiltOf(knob, isFacing());
      tryOut(hold!, tilted(hold!.edit.standing, nod, roll));
    },
    tilted: () => drop(),
    knob: () => knobOf(spotHere()?.pin ?? { nod: 0, roll: 0 }, isFacing()),
    pinHere() {
      change(
        ({ pin }) => pin,
        (at) => `Held as it is at ${at}.`,
      );
    },
    ask: (what) => void dispatch(pinAsked(what)),
    lookAt,
    remove() {
      const spot = spotHere();
      if (!spot) return;
      const { takeId, atS, sceneS } = spot;
      const words = `Removed the pin at ${clock(sceneS)}.`;
      make(pinRemoved({ takeId, atS }), sceneS, words);
    },
    goTo({ actorId, sceneS }) {
      if (take(actorId)) player()?.seek(sceneS);
    },
    letGo: () => select(null),
    paused() {
      const { document: known, session } = state().theater;
      if (sheetOf(state()) !== null) return;
      const selectedId = selectedOf(state());
      if (selectedId !== null) {
        const near = pinAt(known.scene, selectedId, headS(), PIN_NEAR_S);
        if (near !== null) player()?.seek(near.sceneS);
        return;
      }
      const on = player()?.shown() ?? [];
      const isOpen = OPEN.includes(session.state) && session.pickedId === null;
      if (canTouch(state()) && isOpen && on.length === 1)
        select(on[0]!.actorId);
    },
    moved: () => select(state().page.selectedId),
    went(undone, how) {
      const { actorId, tuned } = undone;
      const word = how === "undone" ? "Undone" : "Done again";
      if (tuned !== undefined) {
        select(actorId);
        dispatch(noted(`${word}: the ${tuned.of} of ${theName(actorId)}.`));
        return;
      }
      const sceneS = momentOf(document().scene, undone);
      if (sceneS === null) return;
      player()?.seek(sceneS);
      select(actorId);
      const at = clock(sceneS);
      dispatch(noted(`${word}: a pin of ${theName(actorId)} at ${at}.`));
    },
    isHeld: () => hold !== null && hold.is !== "tilt",
  };
}
