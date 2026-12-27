/**
 * Changes when each voice of the play speaks, by hand. What a finger still
 * pulls is only shown; a change is one step of the scene, saved and heard at
 * once, when the finger lets go.
 *
 * Sidecar: `speech-editor.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import {
  takesToEdit,
  theaterDocumentActions,
  theaterDocumentReducer,
  type SceneStep,
  type TheaterDocumentState,
} from "../theater-document";
import { pageActions, type PageRootState } from "./page-slice";
import { canEditSpeeches, tidyingOf, tidyOffer } from "./page-view";
import type { ScenePlayer } from "./scene-player";
import {
  lanesOf,
  type EditedTake,
  type Lane,
  type SpeechBlocks,
  type SpeechId,
} from "./speech-lanes";
import { cropOf, moveOf } from "./speech-moves";
import {
  changedSpot,
  replayOf,
  speechIn,
  type SpeechSpot,
  type Stop,
} from "./speech-spots";
import type { TheaterLog } from "./theater-log";
import type { FlowEvent } from "./theater-session-slice";

interface EditorOptions {
  readonly state: () => PageRootState;
  readonly dispatch: (action: UnknownAction) => void;
  /** One event of the flow. */
  readonly step: (event: FlowEvent) => boolean;
  /** `null` before the first start of AR. */
  readonly player: () => ScenePlayer | null;
  /** The scene was changed: it has to be written. */
  readonly changed: () => void;
  /** Whatever else a hand is doing in the scene is over. */
  readonly begins: () => void;
  readonly log: Pick<TheaterLog, "add">;
}

/** The play as it is seen now, with what a finger tries. */
export interface SeenPlay {
  readonly takes: readonly EditedTake[];
  readonly lanes: readonly Lane[];
}

/** What came of a pull so far. */
export interface Pulled {
  /** The gap was drawn to the one that sounds like an answer. */
  readonly isNatural: boolean;
  /** The finger is further than the speech can go. */
  readonly isStopped: boolean;
  /** Who allowed no more; `null` for nobody, and for a crop. */
  readonly stop: Stop | null;
}

/** Where a change is heard: from `from`, and `to` is where its gap ends. */
export interface Replay {
  readonly spot: SpeechSpot;
  readonly from: number;
  readonly to: number;
}

export interface SpeechEditor {
  /** The same object until something of it changes. */
  play(): SeenPlay;
  /** A finger takes hold. Gives the speeches that would move along with it,
   *  none for a crop; `null` where nothing may be changed now. `only`: nobody
   *  but the same actor comes along. */
  grab(spot: SpeechSpot, only?: boolean): readonly SpeechId[] | null;
  /** It is `byS` seconds from where it took hold; within `nearS` of the
   *  natural gap that is meant. `null`: it holds nothing any more. */
  pull(byS: number, nearS: number): Pulled | null;
  /** It lets go: what was shown is made, stored and heard. */
  drop(): void;
  /** It never was. */
  letBe(): void;
  /** Plays this place again. */
  listen(spot: SpeechSpot): void;
  /** Shows the play with its long pauses short, and plays the first of them.
   *  Nothing is changed by that. */
  tidy(): void;
  /** What is shown is made and stored; what plays goes on. */
  keepTidy(): void;
  /** It never was. */
  leaveTidy(): void;
  /** The state may be another one: shows what is tidied, or no more. */
  readonly follow: () => void;
  /** A speech is meant from here on, and no take. */
  meant(): void;
  /** `step` was undone or done again; `before` is the play before that. */
  went(step: SceneStep, before: SeenPlay): void;
  /** Hears of every place that is played. */
  readonly onReplay: (heard: (replay: Replay) => void) => void;
}

/** A crop is off by less where it was not stopped, seconds. */
const STOPPED_S = 0.02;

export function createSpeechEditor({
  state,
  dispatch,
  step,
  player,
  changed,
  begins,
  log,
}: EditorOptions): SpeechEditor {
  const { speechMoved, speechCropped, pausesTidied } = theaterDocumentActions;
  const heard: ((replay: Replay) => void)[] = [];
  let held: {
    readonly spot: SpeechSpot;
    readonly only: { readonly only?: true };
    /** What would be made of the finger's last step. */
    action: UnknownAction | null;
    byS: number;
  } | null = null;

  const document = (): TheaterDocumentState => state().theater.document;
  const blocks = (): SpeechBlocks => player()?.speeches() ?? {};

  /** What tidying up would be, while it is shown: the same object as long as it
   *  is the same. */
  let tidies: { readonly of: unknown; readonly action: UnknownAction } | null =
    null;
  function tidying(): UnknownAction | null {
    const of = tidyingOf(state());
    if (of === null) return null;
    if (tidies?.of !== of) {
      tidies = { of, action: pausesTidied({ blocks: state().page.speeches }) };
    }
    return tidies.action;
  }
  /** The second at which the person was before that. */
  let wasAtS = 0;
  /** What the player was given of that. */
  let followed: UnknownAction | null = null;
  function follow(): void {
    const action = tidying();
    if (action === followed) return;
    followed = action;
    player()?.preview(action);
  }

  let madeOf: readonly unknown[] = [];
  let made: SeenPlay = { takes: [], lanes: [] };
  function play(): SeenPlay {
    const said = blocks();
    const action = held?.action ?? tidying();
    const of = [document(), action, ...Object.entries(said).flat()];
    const isSame =
      of.length === madeOf.length && of.every((v, i) => v === madeOf[i]);
    if (isSame) return made;
    const seen =
      action === null ? document() : theaterDocumentReducer(document(), action);
    const takes = takesToEdit(seen);
    [madeOf, made] = [of, { takes, lanes: lanesOf(takes, said) }];
    return made;
  }

  /** What a second towards the end would move: that is always possible. */
  function movingWith(
    { takeId, index }: SpeechSpot,
    only: { readonly only?: true },
  ): readonly SpeechId[] {
    const speech = { takeId, index };
    const by = { speech, byS: 1, blocks: blocks(), ...only };
    const after = theaterDocumentReducer(document(), speechMoved(by));
    const { lanes } = play();
    return lanesOf(takesToEdit(after), by.blocks)
      .flatMap((lane) => lane.speeches)
      .filter((one) => one.at !== speechIn(lanes, one)?.at);
  }

  function letBe(): void {
    if (held === null) return;
    held = null;
    player()?.preview(null);
  }

  function meant(): void {
    if (state().theater.session.pickedId === null) return;
    step({ type: "back", pick: true });
  }

  function listen(spot: SpeechSpot): void {
    const range = replayOf(play().lanes, spot);
    if (range === null) return;
    begins();
    for (const hear of heard) hear({ spot, ...range });
    player()?.playAt(range.from);
  }

  function pull(byS: number, nearS: number): Pulled | null {
    if (held === null) return null;
    if (!canEditSpeeches(state())) {
      letBe();
      return null;
    }
    const { spot, only } = held;
    const { takeId, index, end } = spot;
    const by = { speech: { takeId, index }, byS };
    const said = blocks();
    const takes = takesToEdit(document());
    held.action =
      end === undefined
        ? speechMoved({ ...by, ...only, nearS, blocks: said })
        : speechCropped({ ...by, end, blocks: said });
    player()?.preview(held.action);
    // The figures and the play head go along.
    const speech = speechIn(play().lanes, spot);
    if (speech !== null) {
      const { at, len } = speech;
      player()?.seek(end === "end" ? at + len : at, true);
    }
    if (end !== undefined) {
      const done = cropOf(takes, said, { ...by, end });
      held.byS = done.byS;
      const isStopped = Math.abs(done.byS - byS) > STOPPED_S;
      return { isNatural: false, isStopped, stop: null };
    }
    const done = moveOf(takes, said, { ...by, ...only, nearS });
    held.byS = done.byS;
    const { isNatural, stoppedBy, passes } = done;
    const stop = stoppedBy === null ? null : { by: stoppedBy, passes };
    return { isNatural, isStopped: stop !== null, stop };
  }

  function drop(): void {
    if (held === null) return;
    const { spot, action, byS } = held;
    letBe();
    // Something else has begun meanwhile.
    if (!canEditSpeeches(state())) return;
    const before = document();
    if (action !== null) dispatch(action);
    if (document() !== before) {
      const { takeId, end = null } = spot;
      log.add("speech changed", { takeId, end, byS });
      changed();
    }
    listen(spot);
  }

  return {
    play,
    grab(spot, isAlone = false) {
      letBe();
      if (!canEditSpeeches(state()) || tidying() !== null) return null;
      if (speechIn(play().lanes, spot) === null) return null;
      begins();
      dispatch(pageActions.begun(null));
      meant();
      player()?.pause();
      const only = isAlone ? { only: true as const } : {};
      held = { spot, only, action: null, byS: 0 };
      return spot.end === undefined ? movingWith(spot, only) : [];
    },
    pull,
    drop,
    letBe,
    listen,
    meant,
    tidy() {
      const [first] = tidyOffer(state())?.pauses ?? [];
      if (first === undefined) return;
      letBe();
      player()?.pause();
      wasAtS = player()?.headS() ?? 0;
      dispatch(pageActions.tidyShown(true));
      follow();
      listen(first.speech);
    },
    keepTidy() {
      const action = tidying();
      if (action === null) return;
      const pauses = tidyingOf(state())!.pauses.length;
      dispatch(action);
      dispatch(pageActions.tidyShown(false));
      follow();
      log.add("pauses tidied", { pauses });
      changed();
    },
    leaveTidy() {
      player()?.pause();
      dispatch(pageActions.tidyShown(false));
      follow();
      player()?.seek(wasAtS);
    },
    follow,
    went({ kind, actorId }, before) {
      if (kind !== "move" && kind !== "crop" && kind !== "tidy") return;
      const spot = changedSpot(before.lanes, play().lanes, actorId);
      if (spot !== null) listen(spot);
    },
    onReplay: (hear) => void heard.push(hear),
  };
}
