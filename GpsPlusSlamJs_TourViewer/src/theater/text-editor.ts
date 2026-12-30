/**
 * The page on which the text of a play is typed: what is typed becomes the
 * text when the page is left, and what cannot be used yet waits beside the
 * play.
 *
 * Sidecar: `text-editor.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import { newLibraryId } from "../characters/character-record";
import { theaterDocumentActions } from "../theater-document";
import { allCalledFirst } from "./actor-words";
import { castActions, type CastRootState } from "./cast-slice";
import { textInFile } from "./text-file";
import { promptFor } from "./text-prompt";
import {
  NOBODY,
  textOfScene,
  textWith,
  type Answer,
  type Answers,
} from "./text-speakers";
import {
  isAllKnown,
  isLeftTo,
  mayBeUsed,
  placesIn,
  tooLongWords,
  typedOf,
  waitsWords,
} from "./text-view";
import type { TheaterDevice } from "./theater-device";
import { mayCast } from "./theater-session-slice";

interface TextOptions {
  readonly state: () => CastRootState;
  readonly dispatch: (action: UnknownAction) => unknown;
  /** Changes the play and writes it; gives whether it was changed. */
  readonly change: (action: UnknownAction) => boolean;
  readonly clipboard: TheaterDevice["clipboard"];
  readonly say: (text: string, isBad?: boolean) => unknown;
  /** Logs `e` and says it, or `otherwise` when it has no words of its own. */
  readonly failed: (where: string, e: unknown, otherwise: string) => void;
}

interface Unsettled {
  readonly text: string;
  readonly isBad: boolean;
  /** It is stored nowhere: the page has to stay open. */
  readonly stays: boolean;
}

/** Nothing here rejects: what went wrong is said on the page. */
export interface TextEditor {
  /** The page of the text, or that page anew once the play has another text. */
  open(): void;
  /** The text as far as it is typed. */
  type(text: string): void;
  /** What was copied last comes in; only where there is no text. */
  paste(): Promise<void>;
  openFile(file: Blob): Promise<void>;
  copyPrompt(): Promise<void>;
  takeOut(): void;
  /** Whether somebody has to be asked about what is typed. */
  asks(): boolean;
  /** Asks who says the lines of the names that nobody has. */
  ask(): void;
  answer(key: string, answer: Answer): void;
  /** The text with these answers is that of the play. */
  use(): void;
  /** What is typed becomes the text of the play. Gives why not, in words;
   *  then it waits beside the play. `null`: nothing is left to do. */
  settle(): Unsettled | null;
  /** The page may be gone in a moment: as `settle`, but an empty paper takes
   *  nothing out of the play. Nobody has left it so yet. */
  store(): void;
  /** Nobody waits any more for what was copied or for a file. */
  callOff(): void;
}

/** So long after the last key what was typed is stored, ms: a page can end
 *  without a word. */
const STORED_AFTER_MS = 700;
/** A longer text is read when it is stored: at the most that a play can have,
 *  a key would wait for the reading. */
const READ_AT_ONCE = 20_000;
/** More letters at once are pasted. */
const PASTED = 200;

const NOT_NOW = "The text cannot be changed right now. Try again.";
const NO_PASTE =
  "This browser does not let the page paste. Hold a finger on the paper and choose Paste.";
const NOTHING_COPIED =
  "There is no text to paste. Copy one first, then come back.";
const NO_COPY = "This browser did not let the page copy. Try again.";
const COPIED =
  "Copied. Paste it into an AI app, answer its questions, then bring the text back here.";
const NOT_READ = "This file could not be read. Try again.";

export function createTextEditor({
  state,
  dispatch,
  change,
  clipboard,
  say,
  failed,
}: TextOptions): TextEditor {
  const { textOpened, textWritten, sheetShown, castBegun } = castActions;
  const { textGrown, textCaughtUp } = castActions;
  const { textSet, textTyped } = theaterDocumentActions;
  const cast = () => state().cast;
  const scene = () => state().theater.document.scene;
  const newId = (): string => newLibraryId(Date.now(), Math.random);
  let later: ReturnType<typeof setTimeout> | undefined;
  /** Something else was asked for, or nothing any more. */
  let asked = 0;

  /** What all that is typed says. */
  function read() {
    const { textRead, textDraft } = cast();
    if (textRead !== textDraft) dispatch(textCaughtUp());
    return typedOf(state());
  }
  /** What the play gets of `typed`. */
  function madeOf(typed: Parameters<typeof textWith>[1], answers: Answers) {
    const { isText, textBefore } = cast();
    const { page, theater } = state();
    const { draft } = theater.document;
    return textWith(scene(), typed, answers, newId, {
      ...(isText && { old: textBefore.parts ?? [] }),
      waiting: [...(draft ? [draft] : []), ...page.waiting],
    });
  }

  /** Stores what is typed beside the play; gives whether it is there. What
   *  waited there before is no less worth because the paper is empty now. */
  function keepTyped(): boolean {
    clearTimeout(later);
    const { textDraft, textBefore } = cast();
    if (textDraft === null) return true;
    const isPlays = textDraft === textOfScene(scene());
    const isEmpty = textDraft.trim() === "";
    const wanted = isEmpty ? textBefore.typed : isPlays ? undefined : textDraft;
    change(textTyped(wanted ?? null));
    return scene().typed === wanted;
  }
  const isRefused = (): boolean => !mayCast(state().theater);

  function settle(): Unsettled | null {
    clearTimeout(later);
    if (cast().textDraft === null && scene().typed === undefined) {
      if (!isLeftTo(scene())) return null;
    }
    const stays = !keepTyped();
    const typed = read();
    if (typed.kind === "refused") {
      return { text: tooLongWords(typed), isBad: true, stays };
    }
    const notNow = { text: NOT_NOW, isBad: true, stays: true };
    const made = madeOf(typed, {});
    if (made === null) {
      // Whoever goes back did nothing wrong.
      return stays ? notNow : { text: waitsWords(typed), isBad: false, stays };
    }
    if (change(textSet(made)) || !isRefused()) return null;
    const { textDraft } = cast();
    const isNew = textDraft !== null && textDraft !== textOfScene(scene());
    return isNew ? notNow : null;
  }

  /** Puts in what `get` gives, unless it is called off. */
  async function bring(
    kind: "pasting" | "opening",
    get: () => Promise<string>,
    where: string,
    otherwise: string,
  ): Promise<void> {
    if (cast().busy !== null || !cast().isText) return;
    const mine = ++asked;
    dispatch(castBegun(kind));
    try {
      // A field knows only this line end, and would never be equal to others.
      const text = (await get()).replace(/\r\n?/g, "\n");
      if (mine !== asked) return;
      dispatch(castActions.castEnded());
      if (text.trim() === "") return void say(NOTHING_COPIED, true);
      dispatch(textWritten(text));
      keepTyped();
    } catch (e) {
      if (mine === asked) failed(where, e, otherwise);
    }
  }

  return {
    open() {
      const { parts, typed } = scene();
      if (cast().busy !== null) return;
      dispatch(
        textOpened({
          ...(parts && { parts }),
          ...(typed !== undefined && { typed }),
        }),
      );
    },
    type(text) {
      if (cast().busy !== null || !cast().isText) return;
      const { length } = cast().textRead ?? "";
      const isLater =
        text.length > READ_AT_ONCE && Math.abs(text.length - length) < PASTED;
      dispatch(isLater ? textGrown(text) : textWritten(text));
      clearTimeout(later);
      later = setTimeout(() => {
        read();
        keepTyped();
      }, STORED_AFTER_MS);
    },
    paste: () => bring("pasting", clipboard.read, "paste a text", NO_PASTE),
    openFile: (file) =>
      bring("opening", () => textInFile(file), "open a text", NOT_READ),
    async copyPrompt() {
      if (cast().busy !== null) return;
      const mine = ++asked;
      dispatch(castBegun("copying"));
      try {
        const names = scene().actors.map((actor) => actor.name);
        await clipboard.write(promptFor(names));
        if (mine === asked) say(COPIED);
      } catch (e) {
        if (mine === asked) failed("copy the prompt", e, NO_COPY);
      }
    },
    takeOut() {
      if (cast().busy !== null) return;
      const isKept = keepTyped();
      const isOut = change(textSet({ parts: [] }));
      if (!isOut && isRefused()) return void say(NOT_NOW, true);
      dispatch(castActions.textLeft());
      if (isOut && isKept) {
        say("The text is out of the play. Undo brings it back.");
      }
    },
    asks() {
      const typed = read();
      return typed.kind === "read" && !isAllKnown(typed);
    },
    ask() {
      const typed = read();
      if (cast().busy !== null || typed.kind === "refused") return;
      if (isAllKnown(typed) && typed.asked.length === 0) return;
      keepTyped();
      const { needsPlace, ...places } = placesIn(state(), typed);
      let { room } = places;
      // Mostly headings and what somebody does. It is seen before it is used.
      const answers: Record<string, Answer> =
        typed.nobody.length === 0 ? {} : { [NOBODY]: "out" };
      for (const one of typed.asked) {
        const n = needsPlace(one.outId) ? 1 : 0;
        if (!one.isNeeded || n > room) continue;
        answers[one.key] = "new";
        room -= n;
      }
      dispatch(sheetShown({ is: "speakers", answers }));
    },
    answer: (key, answer) =>
      void dispatch(castActions.speakerChosen({ key, answer })),
    use() {
      const { sheet, busy } = cast();
      const typed = read();
      if (busy !== null || sheet?.is !== "speakers") return;
      if (typed.kind === "refused" || !mayBeUsed(state())) return;
      const { answers }: { readonly answers: Answers } = sheet;
      const before = scene().actors;
      const made = madeOf(typed, answers);
      if (made === null) return;
      keepTyped();
      const isIn = change(textSet(made)) || scene().typed === undefined;
      if (!isIn || isRefused()) return void say(NOT_NOW, true);
      clearTimeout(later);
      dispatch(castActions.figureOpened({ actorId: null }));
      const came = scene().actors.filter(
        (one) => !before.some((o) => o.actorId === one.actorId),
      );
      const names = allCalledFirst(came.map(({ name }) => name));
      const are = came.length === 1 ? "is" : "are";
      const where =
        came.length === 0
          ? "The text is in the play"
          : `${names} ${are} on the stage now`;
      say(
        made.isLess
          ? `${where}. What you left out comes back with Undo.`
          : `${where}.`,
      );
    },
    settle,
    store() {
      if (cast().textDraft?.trim() === "") clearTimeout(later);
      else settle();
    },
    callOff: () => void (asked += 1),
  };
}
