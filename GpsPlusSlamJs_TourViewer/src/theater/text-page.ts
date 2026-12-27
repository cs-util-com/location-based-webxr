/**
 * Draws the text of a play into the page of who plays: its entry below the
 * stage, the paper on which it is typed, and the question who says the lines
 * of a name that nobody has.
 *
 * Sidecar: `text-page.ts.md`.
 */

import { watchKeyboard } from "../phone-keyboard";
import type { CastEditor } from "./cast-editor";
import type { castView } from "./cast-view";
import {
  elementIn,
  setButton,
  setLine,
  setOffer,
  setText,
  whenChanged,
} from "./page-elements";
import { FORM } from "./text-prompt";
import type { Answer } from "./text-speakers";
import type { SpeakersView } from "./text-view";

type View = NonNullable<ReturnType<typeof castView>>;

interface TextPageOptions {
  readonly editor: Pick<CastEditor, "text" | "back">;
  /** Runs what a tap on this button does. */
  readonly hear: (button: HTMLElement, run: () => void) => void;
}

interface TextPage {
  render(view: Pick<View, "entry" | "text">): void;
  renderSpeakers(view: SpeakersView): void;
  /** The focus is where the person came from. */
  focusEntry(): void;
}

/** Draws into `#cast-page` of `theater.html`. Throws when it lacks an
 *  element. */
export function createTextPage(
  main: HTMLElement,
  { editor, hear }: TextPageOptions,
): TextPage {
  const doc = main.ownerDocument;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
    elementIn<T>(main, selector);
  const { text } = editor;

  const entry = $<HTMLButtonElement>(".entry");
  hear(entry, () => text.open());

  const page = $(".script");
  const paper = $<HTMLTextAreaElement>("#cast-text");
  const ways = $(".paper-ways");
  const file = $<HTMLInputElement>("#text-file");
  const [openFile, copyPrompt, left, done, takeOut] = [
    ...[".open-file", ".copy-prompt", ".left-lines", ".done", ".take-out"],
  ].map((selector) => $<HTMLButtonElement>(selector)) as [
    ...[HTMLButtonElement, HTMLButtonElement, HTMLButtonElement],
    ...[HTMLButtonElement, HTMLButtonElement],
  ];
  const state = $(".script-state p");
  paper.placeholder = FORM;
  paper.addEventListener("input", () => text.type(paper.value));
  hear(openFile, () => file.click());
  file.addEventListener("change", () => {
    const [chosen] = file.files ?? [];
    // So that the same file can be chosen again.
    file.value = "";
    if (chosen) void text.openFile(chosen);
  });
  hear(copyPrompt, () => void text.copyPrompt());
  hear(left, () => text.ask());
  hear(takeOut, () => text.takeOut());
  hear(done, () => {
    // What it says of a long text may be a moment old.
    if (done.dataset["does"] === "paste") void text.paste();
    else if (text.asks()) text.ask();
    else editor.back();
  });
  if (doc.defaultView !== null) watchKeyboard(doc.defaultView, page);

  /** The words of a button that has a picture as well. */
  function setWords(
    button: HTMLButtonElement,
    view: Parameters<typeof setButton>[1],
  ): void {
    setText(elementIn(button, "span"), view.label);
    button.disabled = view.isDisabled;
    button.setAttribute("aria-busy", String(view.isBusy));
  }

  const rows = $('[data-sheet="speakers"] .speakers');
  const use = $<HTMLButtonElement>('[data-sheet="speakers"] button');
  hear(use, () => text.use());
  // One that is made anew under a finger closes its list.
  const makeRows = whenChanged(
    (all: readonly Omit<SpeakersView["rows"][number], "answer">[]) => {
      rows.replaceChildren(
        ...all.map(({ key, name, note, options }) => {
          const row = doc.createElement("label");
          const [who, small] = [
            doc.createElement("b"),
            doc.createElement("small"),
          ];
          who.textContent = name;
          small.textContent = note;
          const select = doc.createElement("select");
          select.append(
            ...options.map(({ value, label }) => {
              const option = doc.createElement("option");
              option.value = value;
              option.textContent = label;
              return option;
            }),
          );
          select.addEventListener("change", () =>
            text.answer(key, select.value as Answer),
          );
          row.append(who, small, select);
          return row;
        }),
      );
    },
  );

  return {
    render({ entry: way, text: view }) {
      setText(elementIn(entry, "b"), way.label);
      setLine(elementIn(entry, "small"), way.note);
      entry.toggleAttribute("data-has", way.hasText);
      if (view === null) return;
      // The caret stays where it is as long as the text is what was typed.
      if (paper.value !== view.text) {
        paper.value = view.text;
        paper.setSelectionRange(0, 0);
        paper.scrollTop = 0;
      }
      paper.readOnly = view.isBusy;
      ways.hidden = !view.isEmpty;
      setText(state, view.said?.text ?? view.status);
      state.classList.toggle("bad", view.said?.isBad === true);
      setOffer(left, view.left);
      done.dataset["does"] = view.does;
      setButton(done, view.main);
      setWords(openFile, view.openFile);
      setWords(copyPrompt, view.copyPrompt);
      setButton(takeOut, view.takeOut);
      // It keeps its place, so that nothing moves with the first letter.
      takeOut.toggleAttribute("data-away", view.isEmpty);
    },
    renderSpeakers(view) {
      makeRows(view.rows.map(({ answer: _answer, ...row }) => row));
      rows.querySelectorAll("select").forEach((select, i) => {
        const { answer } = view.rows[i]!;
        if (select.value !== answer) select.value = answer;
      });
      const sheet = elementIn(main, '[data-sheet="speakers"]');
      setLine(elementIn(sheet, ".doubt"), view.doubt);
      setLine(elementIn(sheet, ".trouble"), view.trouble);
      setButton(use, view.use);
    },
    focusEntry: () => entry.focus({ preventScroll: true }),
  };
}
