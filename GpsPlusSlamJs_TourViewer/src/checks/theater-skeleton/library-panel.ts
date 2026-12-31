/**
 * The sheets of the characters of this device: the list, what can be done with
 * one of them, its name, and the prompt for a new one.
 *
 * Sidecar: `library-panel.ts.md`.
 */

import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import { giveCharacterFile } from "../../characters/character-file";
import type { CharacterLibrary } from "../../characters/character-library";
import type { CharacterRecord } from "../../characters/character-record";
import { cropThumb, whenMade } from "../../characters/character-thumb";
import {
  keepDescription,
  storedDescription,
} from "../../characters/draft-storage";
import {
  IDEAS,
  PROMPT_COPIED,
  PROMPT_SELECTED,
  promptHtml,
  promptText,
  selectAllOf,
} from "../../characters/maker-prompt";
import { busy } from "../../characters/busy-and-undo";
import {
  elementIn,
  setLine,
  setText,
  whenChanged,
} from "../../theater/page-elements";
import type { CharacterShelf } from "./character-shelf";
import {
  charactersActions,
  shownCharacters,
  type CharactersState,
} from "./characters-slice";
import type { PageSheets } from "./page-sheets";
import { beingSaved } from "./skeleton-words";

/** Shorter ones describe nobody. */
const LEAST_WORDS = 3;
const NO_WORDS =
  "Write a few words about your character first. Any idea is fine.";

export interface LibraryPanel {
  /** Puts what is known now into the sheets. */
  draw(state: CharactersState): void;
  openList(): void;
  /** The description and the prompt for a new one. */
  openNew(): void;
  /** Asks for the name of one of them. */
  askName(libraryId: string): void;
}

export function createLibraryPanel(
  root: Document,
  {
    library,
    shelf,
    sheets,
    state,
    describe,
    choose,
    remove,
    isSaving,
    say,
  }: {
    readonly library: () => Promise<CharacterLibrary>;
    readonly shelf: Pick<CharacterShelf, "refresh" | "rename">;
    readonly sheets: PageSheets;
    readonly state: () => CharactersState;
    readonly describe: (
      action: ReturnType<typeof charactersActions.described>,
    ) => void;
    readonly choose: (entry: CharacterRecord) => void;
    readonly remove: (entry: CharacterRecord) => void;
    /** Whether a new cut of that one is on its way, which takes its place. */
    readonly isSaving: (libraryId: string) => boolean;
    readonly say: (words: string, isError?: boolean) => void;
  },
): LibraryPanel {
  const sheet = (id: string): HTMLDialogElement =>
    elementIn<HTMLDialogElement>(root, id);
  const button = (id: string): HTMLButtonElement =>
    elementIn<HTMLButtonElement>(root, id);
  const entryOf = (libraryId: string): CharacterRecord | undefined =>
    state().entries?.find((one) => one.libraryId === libraryId);

  /** Says so when it can be neither changed nor shown now. */
  function isFree({ libraryId, name }: CharacterRecord): boolean {
    const isBusy = isSaving(libraryId);
    if (isBusy) say(beingSaved(name), true);
    return !isBusy;
  }

  // ---- the pictures of the list ----
  const thumbs = new Map<string, Promise<string>>();
  /** Empty when there is none to show. */
  function thumbOf(id: string): Promise<string> {
    let thumb = thumbs.get(id);
    if (thumb === undefined) {
      thumb = library()
        .then((lib) => lib.files(id))
        .then(({ image }) => cropThumb(image))
        .catch(() => "");
      thumbs.set(id, thumb);
    }
    return thumb;
  }

  // ---- one of them ----
  const one = sheet("#one");
  let chosen = "";
  const nameWords = ({ autoName }: CharacterRecord): string =>
    autoName ? "Give it a name" : "Rename";
  function openOne(entry: CharacterRecord): void {
    chosen = entry.libraryId;
    setText(elementIn(one, "h2"), entry.name);
    setText(button("#one-name"), nameWords(entry));
    sheets.open(one);
  }
  button("#one-name").addEventListener("click", () => {
    one.close();
    askName(chosen);
  });
  const fileButton = button("#one-file");
  fileButton.addEventListener("click", () => {
    const entry = entryOf(chosen);
    if (entry === undefined) return;
    void busy(fileButton, "Making the file…", () =>
      giveCharacterFile(library, entry, say),
    );
  });
  button("#one-delete").addEventListener("click", () => {
    const entry = entryOf(chosen);
    one.close();
    if (entry !== undefined && isFree(entry)) remove(entry);
  });

  // ---- its name ----
  const nameIt = sheet("#name-it");
  const field = elementIn<HTMLInputElement>(nameIt, "#name");
  const trouble = elementIn(nameIt, ".field-msg");
  let named = "";
  function askName(libraryId: string): void {
    const entry = entryOf(libraryId);
    if (entry === undefined || !isFree(entry)) return;
    named = libraryId;
    // Another one may come onto the canvas behind it.
    const { name, autoName } = entry;
    const title = autoName ? `A name for ${name}` : `Rename ${name}`;
    setText(elementIn(nameIt, "h2"), title);
    field.value = autoName ? "" : name;
    setLine(trouble, "");
    sheets.open(nameIt);
    field.focus();
  }
  elementIn(nameIt, "form").addEventListener("submit", (event) => {
    event.preventDefault();
    const save = elementIn<HTMLButtonElement>(nameIt, "[type=submit]");
    if (save.disabled) return;
    void busy(save, "Saving…", async () => {
      try {
        const { name } = await shelf.rename(named, field.value);
        nameIt.close();
        say(`Renamed: ${name}`);
      } catch (e) {
        setLine(trouble, e instanceof Error ? e.message : String(e));
        field.focus();
      }
    });
  });

  // ---- the list ----
  const list = elementIn(root, "#saved");
  const count = elementIn(root, "#how-many");
  /** Nothing has the keyboard focus any more. */
  const isFocusLost = (): boolean => root.activeElement === root.body;
  const moreOf = (libraryId: string): HTMLElement | null =>
    list.querySelector(`[data-id="${libraryId}"] .btn`);
  nameIt.addEventListener("close", () => {
    // The row that it was opened from may be made anew by now.
    if (isFocusLost()) moreOf(named)?.focus();
  });
  /** The keyboard focus stays where it was in the list, and with a row that is
   *  gone at the one in its place. */
  function fill(rows: readonly HTMLElement[]): void {
    const held = root.activeElement;
    const at = [...list.children].findIndex((row) => row.contains(held));
    const kind = held?.matches(".open") ? ".open" : ".btn";
    const id = (list.children[at] as HTMLElement | undefined)?.dataset["id"];
    list.replaceChildren(...rows);
    if (at < 0) return;
    const row =
      rows.find(({ dataset }) => dataset["id"] === id) ??
      rows[Math.min(at, rows.length - 1)];
    (row?.querySelector<HTMLElement>(kind) ?? button("#new-one")).focus();
  }
  function rowOf(entry: CharacterRecord, isMade: boolean): HTMLElement {
    const { libraryId, name, autoName, createdAtIso } = entry;
    const row = root.createElement("div");
    row.className = "one";
    row.dataset["id"] = libraryId;
    const open = root.createElement("button");
    open.type = "button";
    open.className = "open";
    const picture = root.createElement("img");
    picture.className = "thumb";
    picture.alt = "";
    void thumbOf(libraryId).then((url) => {
      if (url !== "") picture.src = url;
    });
    const words = root.createElement("span");
    const called = root.createElement("b");
    called.textContent = name;
    const about = root.createElement("small");
    about.textContent = [
      ...(isMade ? ["New"] : []),
      ...(autoName ? ["No name yet"] : []),
      whenMade(createdAtIso),
    ].join(" · ");
    words.append(called, about);
    open.append(picture, words);
    open.addEventListener("click", () => {
      if (!isFree(entry)) return;
      sheets.closeAll();
      choose(entry);
    });
    const more = root.createElement("button");
    more.type = "button";
    more.className = "btn btn--icon";
    more.textContent = "⋮";
    more.setAttribute("aria-label", `More for ${name}`);
    more.setAttribute("aria-haspopup", "dialog");
    more.addEventListener("click", () => openOne(entry));
    row.append(open, more);
    return row;
  }
  function note(text: string): HTMLElement {
    const line = root.createElement("p");
    line.className = "dim";
    line.textContent = text;
    return line;
  }
  const drawList = whenChanged(
    ({
      entries,
      trouble: why,
      made,
    }: {
      readonly entries: readonly CharacterRecord[] | null;
      readonly trouble: string;
      readonly made: readonly string[];
    }) => {
      setText(count, "");
      if (why !== "") {
        fill([note(`The characters on this device could not be read: ${why}`)]);
      } else if (entries === null) {
        fill([note("Looking for your characters…")]);
      } else if (entries.length === 0) {
        fill([note("No characters are saved on this device yet.")]);
      } else {
        setText(count, ` (${entries.length})`);
        fill(
          entries.map((entry) => rowOf(entry, made.includes(entry.libraryId))),
        );
      }
    },
  );

  // ---- a new one ----
  const text = elementIn<HTMLTextAreaElement>(root, "#description");
  const prompt = elementIn(root, "#prompt");
  const copied = elementIn(root, "#copy-note");
  const copy = button("#copy-prompt");
  const drawPrompt = whenChanged((description: string) => {
    prompt.innerHTML = promptHtml(description);
    if (text.value !== description) text.value = description;
    setText(copy, "Copy the prompt");
    setLine(copied, "");
  });
  /** Whether the storage has what was written here. */
  let isStored = true;
  const noWords = elementIn(root, "#no-words");
  function write(words: string): void {
    describe(charactersActions.described(words));
    isStored = keepDescription(words);
    setLine(noWords, "");
  }
  text.addEventListener("input", () => write(text.value));
  function openNew(): void {
    // It may have been written in another tab meanwhile.
    if (isStored) describe(charactersActions.described(storedDescription()));
    setLine(noWords, "");
    sheets.open(sheet("#new"));
  }
  button("#new-one").addEventListener("click", openNew);
  const ideas = elementIn<HTMLDetailsElement>(root, "#ideas");
  elementIn(ideas, "div").append(
    ...IDEAS.map((idea) => {
      const row = root.createElement("button");
      row.type = "button";
      row.className = "deed";
      row.textContent = idea;
      row.addEventListener("click", () => {
        write(idea);
        ideas.open = false;
        text.focus();
      });
      return row;
    }),
  );
  copy.addEventListener("click", () => {
    if (text.value.trim().length < LEAST_WORDS) {
      setLine(noWords, NO_WORDS);
      text.focus();
      return;
    }
    const { clipboard } = navigator as Partial<Navigator>;
    void copyWithFeedback(
      copy,
      promptText(state().description),
      clipboard && ((words) => clipboard.writeText(words)),
      {
        ...{ busy: "Copying…", done: "Copied", failed: "Copy the prompt" },
        onDone: () => setLine(copied, PROMPT_COPIED),
        onFailed() {
          prompt.focus();
          selectAllOf(prompt);
          setLine(copied, PROMPT_SELECTED);
        },
      },
    );
  });

  return {
    draw(now) {
      const { trouble: why, made } = now;
      drawList({ entries: shownCharacters(now), trouble: why, made });
      drawPrompt(now.description);
    },
    openList() {
      sheets.open(sheet("#who"));
      void shelf.refresh();
    },
    openNew,
    askName,
  };
}
