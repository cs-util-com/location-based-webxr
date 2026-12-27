/**
 * Changes how a character sounds and moves, from its open sheet: each change is
 * one step of the scene, written at once and heard or seen as soon as it is
 * made.
 *
 * Sidecar: `sheet-editor.ts.md`.
 */

import { called } from "./actor-words";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  theaterDocumentActions,
  type Settings,
  type Tuned,
} from "../theater-document";
import {
  actorOf,
  storedMovement,
  storedVoice,
  voiceOf,
} from "./actor-settings";
import type { MovementSettings } from "./movement-settings";
import { pageActions, type PageRootState } from "./page-slice";
import { nameOf, selectedOf, sheetOf } from "./pin-view";
import type { ScenePlayer } from "./scene-player";
import { errorFields, type TheaterLog } from "./theater-log";
import {
  soundsLike,
  type VoiceSettings,
  type VoiceWay,
} from "./voice/voice-settings";

interface EditorOptions {
  readonly state: () => PageRootState;
  readonly dispatch: (action: UnknownAction) => void;
  /** `null` before the first start of AR. */
  readonly player: () => ScenePlayer | null;
  /** The scene was changed: it has to be written. */
  readonly changed: () => void;
  readonly log: Pick<TheaterLog, "add">;
}

export interface SheetEditor {
  /** The sheet of the character at hand, whose takes begin to play. */
  open(): void;
  close(): void;
  /** From here on the character sounds like this in all of its takes. When it
   *  does already, a voice that could not be made is tried again. */
  sound(voice: VoiceSettings): void;
  /** From here on it moves like this in all of its takes. */
  move(movement: MovementSettings): void;
  /** From here on every changed voice is made in this way. */
  way(way: VoiceWay): void;
  /** Its own voice is heard while `isHeld`, or until it gets another one: the
   *  button may be of no use then, and may not hear the finger go. */
  own(isHeld: boolean): void;
  /** This voice of `actorId` could not be made. */
  failed(actorId: string, voice: VoiceSettings, error: unknown): void;
}

export function createSheetEditor({
  state,
  dispatch,
  player,
  changed,
  log,
}: EditorOptions): SheetEditor {
  const { settingsSet, settingsWithdrawn } = theaterDocumentActions;
  const { sheetOpened, ownVoiceHeard, begun, warnedLater, wayChosen } =
    pageActions;

  function listen(): void {
    if (player()?.isPlaying() === false) player()?.play();
  }

  /** Gives the character at hand `settings`, and `noted` hears whom, when that
   *  changes anything. Gives whether it did. */
  function tune(
    of: Tuned,
    settings: Settings | null,
    noted: (actorId: string) => void,
  ): boolean {
    const actorId = sheetOf(state());
    if (actorId === null) return false;
    dispatch(begun(null));
    const before = state().theater.document;
    dispatch(settingsSet({ actorId, of, settings }));
    const isChange = state().theater.document !== before;
    if (isChange) {
      noted(actorId);
      changed();
    }
    listen();
    return isChange;
  }

  /** Whether `voice` is what the last change gave to `actorId`. */
  function isLastChange(
    actorId: string,
    of: Tuned,
    voice: VoiceSettings,
  ): boolean {
    const { scene, past } = state().theater.document;
    const last = past
      .filter((step) => step.actorId === actorId && step.tuned?.of === of)
      .at(-1);
    return (
      last !== undefined &&
      soundsLike(voiceOf({ voice: last.tuned?.to }), voice) &&
      soundsLike(voiceOf(actorOf(scene, actorId)), voice)
    );
  }

  function own(isHeld: boolean): void {
    if (isHeld === state().page.isOwnVoice) return;
    if (isHeld && sheetOf(state()) === null) return;
    dispatch(ownVoiceHeard(isHeld));
    if (isHeld) listen();
  }

  return {
    open() {
      if (selectedOf(state()) === null) return;
      dispatch(sheetOpened(true));
      listen();
    },
    close() {
      dispatch(sheetOpened(false));
      player()?.pause();
    },
    sound(voice) {
      const { pitch, size, rough, tremble } = voice;
      const isChange = tune("voice", storedVoice(voice), (actorId) => {
        own(false);
        log.add("voice changed", { actorId, pitch, size, rough, tremble });
      });
      // Tapped once more: it could not be made before.
      const actorId = sheetOf(state());
      if (!isChange && actorId !== null) player()?.makeVoiceAgain(actorId);
    },
    move(movement) {
      const { upright, smooth } = movement;
      tune("movement", storedMovement(movement), (actorId) =>
        log.add("movement changed", { actorId, upright, smooth }),
      );
    },
    way(way) {
      if (sheetOf(state()) === null) return;
      dispatch(begun(null));
      dispatch(wayChosen(way));
      own(false);
      listen();
    },
    own,
    failed(actorId, voice, error) {
      const { name, message } = errorFields("voice", error);
      log.add("voice failed", { actorId, name, message });
      if (isLastChange(actorId, "voice", voice)) {
        dispatch(settingsWithdrawn({ actorId, of: "voice" }));
        own(false);
        changed();
        const reason =
          "That voice could not be made. You still hear the one before.";
        dispatch(warnedLater(reason));
        return;
      }
      // It came with the scene: what the scene holds is not thrown away.
      const who = nameOf(state().theater.document.scene, actorId);
      const reason = `The changed voice of ${called(who)} cannot be made on this phone now. You hear it as it was spoken.`;
      dispatch(warnedLater(reason));
    },
  };
}
