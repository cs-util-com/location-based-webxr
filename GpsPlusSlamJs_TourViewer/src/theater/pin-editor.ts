/**
 * Puts figures elsewhere by hand: what a finger in the room or at a pin does
 * to the pins of a take. What a hand still changes is only shown; each change
 * is one step of the scene, and saved, when the hand lets go.
 *
 * Sidecar: `pin-editor.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import {
  theaterDocumentActions,
  type SceneStep,
  type TheaterDocumentState,
} from "../theater-document";
import type { Edit } from "./actor-path";
import type { ArStage } from "./ar-stage";
import { characterOf } from "./characters";
import { headingOf, isCarried } from "./figure-place";
import { figuresAt, nextOf } from "./figure-pick";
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
import { canTouch, nameOf, OPEN, selectedOf, sheetOf } from "./pin-view";
import type { Finger, RoomAsks } from "./room-touch";
import type { ScenePlayer } from "./scene-player";
import type { OnScreen } from "./surface-at";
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
  /** `null` outside of AR. */
  readonly stage: () => Pick<
    ArStage,
    "view" | "toScreen" | "surfaceAt" | "isSurfaceSeen"
  > | null;
  /** The scene was changed: it has to be written. */
  readonly changed: () => void;
  readonly log: Pick<TheaterLog, "add">;
}

/** What two fingers have made of a figure so far. */
interface Badge {
  readonly text: string;
  readonly at: OnScreen;
}

export interface PinEditor extends RoomAsks {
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
  badge(): Badge | null;
  /** Fingers in the room move or size a figure. */
  isHeld(): boolean;
  /** Every frame: a figure that is dragged stays under the finger while the
   *  phone moves. */
  frame(): void;
}

/** Pausing this near to a pin means the pin, seconds. */
const PIN_NEAR_S = 0.3;
const DEG = 180 / Math.PI;

/** A change that is not made yet. */
interface Hold {
  readonly is: "move" | "size" | "tilt";
  readonly actorId: string;
  readonly edit: Edit;
  /** Of `move`: from the finger to the figure's feet, px. */
  readonly offset: { readonly x: number; readonly y: number };
  finger: Finger | null;
  /** What was wrong with the place that the finger pointed to last. */
  missed: "far" | "unseen" | null;
  values: PinValues | null;
  words: string;
}

const onScreen = ({ x, y, width, height }: Finger): OnScreen => ({
  x: (2 * x) / width - 1,
  y: 1 - (2 * y) / height,
});
const onGlass = (
  { x, y }: OnScreen,
  { width, height }: Finger,
): Hold["offset"] => ({ x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height });

export function createPinEditor({
  state,
  dispatch,
  step,
  player,
  stage,
  changed,
  log,
}: EditorOptions): PinEditor {
  const { pinSet, pinRemoved } = theaterDocumentActions;
  const { figureSelected, pinAsked, noted, begun } = pageActions;
  let hold: Hold | null = null;

  const document = (): TheaterDocumentState => state().theater.document;
  const theName = (actorId: string): string =>
    `the ${nameOf(document().scene, actorId)}`;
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

  /** From `finger` to where the feet of `actorId` are seen, px. */
  function offsetOf(actorId: string, finger: Finger | null): Hold["offset"] {
    const feet = feetOf(actorId);
    const seen = feet && stage()?.toScreen(feet);
    if (!seen || finger === null) return { x: 0, y: 0 };
    const foot = onGlass(seen, finger);
    return { x: foot.x - finger.x, y: foot.y - finger.y };
  }

  function begin(is: Hold["is"], finger: Finger | null = null): boolean {
    drop();
    const actorId = selectedOf(state());
    const edit = actorId === null ? null : player()?.editAt(actorId);
    if (actorId === null || !edit) return false;
    const offset = offsetOf(actorId, finger);
    hold = {
      ...{ is, actorId, edit, offset, finger: null, missed: null },
      ...{ values: null, words: "" },
    };
    return true;
  }

  /** Shows what would become of it. A hand never rests, and each change makes
   *  the whole way anew. */
  function show(on: Hold, values: PinValues): void {
    if (on.values !== null && looksLike(on.values, values)) return;
    on.values = values;
    player()?.preview(setting(on.edit, values));
  }

  const feetOf = (actorId: string) =>
    player()
      ?.shown()
      .find((one) => one.actorId === actorId)?.placed.feet ?? null;

  /** Puts the dragged figure where the finger points to now. */
  function place(on: Hold): void {
    const { finger, offset, edit, actorId } = on;
    if (finger === null) return;
    const at = { ...finger, x: finger.x + offset.x, y: finger.y + offset.y };
    const feet = stage()?.surfaceAt(
      onScreen(at),
      feetOf(actorId)?.[1] ?? edit.standing.around[1],
    );
    if (feet) show(on, movedTo(edit.standing, feet));
    const isSeen = stage()?.isSurfaceSeen() ?? true;
    on.missed = feet ? (isSeen ? null : "unseen") : "far";
  }

  const MISSED = {
    far: " Your finger was too far away at the end.",
    unseen: " No surface was seen there, so it keeps its height.",
  } as const;
  function movedWords({ actorId, edit }: Hold): string {
    const { scene } = document();
    const at = clock(edit.sceneS);
    const spot = pinAt(scene, actorId, edit.sceneS);
    if (spot !== null) {
      return isStray(spot)
        ? `Pinned at ${at}, in place of the pin from a take that is gone.`
        : `Moved the pin at ${at}.`;
    }
    return pinsOf(scene, actorId).length === 0
      ? `Pinned. The whole path of ${theName(actorId)} moved along.`
      : `Pinned at ${at}. From pin to pin it goes by itself.`;
  }

  /** The hand lets go: what it changed is made. */
  function drop(): void {
    const on = hold;
    hold = null;
    if (on === null) return;
    stage()?.surfaceAt(null, 0);
    const { edit, values, is, missed, actorId } = on;
    if (values === null) {
      player()?.preview(null);
      if (missed === null) return;
      const name = nameOf(document().scene, actorId);
      dispatch(noted(`That is too far away. The ${name} stays here.`));
      return;
    }
    const at = clock(edit.sceneS);
    const words = {
      move: () => movedWords(on) + (missed === null ? "" : MISSED[missed]),
      size: () => `Size and turn are held by the pin at ${at}.`,
      tilt: () => `The head's tilt is held by the pin at ${at}.`,
    }[is]();
    make(setting(edit, values), edit.sceneS, words);
  }

  function cancel(): void {
    if (hold === null) return;
    hold = null;
    stage()?.surfaceAt(null, 0);
    player()?.preview(null);
  }

  /** Behind an open sheet nothing is moved by accident. */
  const canGrab = (): boolean => canTouch(state()) && sheetOf(state()) === null;

  /** The open sheet becomes that of `actorId`, who is heard next. */
  function turnSheet(actorId: string | null): void {
    if (actorId === null || actorId === sheetOf(state())) return;
    dispatch(begun(null));
    select(actorId);
    player()?.play();
  }

  function pick(at: Finger): string | null {
    const view = stage()?.view();
    if (!view) return null;
    const figures = (player()?.shown() ?? []).map(
      ({ actorId, libraryId, placed: { feet, size = 1 } }) => {
        const { sizeM } = characterOf(libraryId).size;
        const isStout = isCarried(sizeM);
        return { actorId, feet, tallM: sizeM * size, isStout };
      },
    );
    const glass = { widthPx: at.width, heightPx: at.height };
    const meant = figuresAt({ ...view, ...glass }, figures, at);
    const heldId = selectedOf(state());
    return meant.find((actorId) => actorId === heldId) ?? nextOf(meant, null);
  }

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
    tap(at) {
      if (!canTouch(state())) return;
      const actorId = pick(at);
      if (sheetOf(state()) !== null) turnSheet(actorId);
      else if (state().page.pinAsk === "look") answer(actorId);
      else if (actorId !== null) take(actorId);
      else if (player()?.isPlaying()) pauseAt(selectedOf(state()));
      else select(null);
    },
    grab(from) {
      const actorId = canGrab() ? pick(from) : null;
      return actorId !== null && take(actorId) && begin("move", from);
    },
    drag(at) {
      if (hold === null) return;
      hold.finger = at;
      place(hold);
    },
    drop,
    pinch() {
      const actorId = canGrab() ? selectedOf(state()) : null;
      return actorId !== null && take(actorId) && begin("size");
    },
    size(times, turn) {
      if (hold === null) return;
      if (times === 1 && turn === 0) {
        // Back where the fingers began: nothing of it is left.
        if (hold.values !== null) player()?.preview(null);
        hold.values = null;
        hold.words = "";
        return;
      }
      const { standing } = hold.edit;
      const pin = sized(standing, times);
      // Clockwise on the screen is clockwise from above: to the right.
      show(hold, turn === 0 ? pin : turnedBy({ ...standing, pin }, -turn));
      const degrees = Math.abs(Math.round(turn * DEG));
      const turned = degrees === 0 ? "" : `, turned ${degrees}°`;
      hold.words = `${Math.round(pin.size * 100)} %${turned}`;
    },
    pinched: drop,
    cancel,
    tilt(knob) {
      if (hold === null && !begin("tilt")) return;
      const { nod, roll } = tiltOf(knob, isFacing());
      show(hold!, tilted(hold!.edit.standing, nod, roll));
    },
    tilted: drop,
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
      if (isOpen && on.length === 1) select(on[0]!.actorId);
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
    badge() {
      const feet = hold?.words ? feetOf(hold.actorId) : null;
      const at = feet && stage()?.toScreen(feet);
      return at ? { text: hold!.words, at } : null;
    },
    isHeld: () => hold !== null && hold.is !== "tilt",
    frame() {
      if (hold?.is === "move") place(hold);
    },
  };
}
