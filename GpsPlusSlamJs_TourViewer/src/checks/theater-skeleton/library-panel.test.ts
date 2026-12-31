// @vitest-environment jsdom
/**
 * Why this test matters: another character can come onto the canvas while the
 * sheet for a name is open. Who does not read whose name it is gives it to the
 * wrong one.
 */
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";

import type { CharacterLibrary } from "../../characters/character-library";
import type { CharacterRecord } from "../../characters/character-record";
import {
  keepDescription,
  storedDescription,
} from "../../characters/draft-storage";
import { charactersActions } from "./characters-slice";
import { createLibraryPanel } from "./library-panel";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const character = (libraryId: string, name: string, autoName: boolean) =>
  ({ libraryId, name, autoName }) as CharacterRecord;

function panelOf(
  entries: () => CharacterRecord[],
  isSaving = (_id: string) => false,
) {
  const [remove, say, choose] = [vi.fn(), vi.fn(), vi.fn()];
  const describe = vi.fn();
  const page = readFileSync("theater-skeleton.html", "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  const rename = vi.fn(() => Promise.resolve(character("a", "Rita", false)));
  const state = () => ({
    ...{ entries: entries(), trouble: "" },
    ...{ leaving: [], made: [], description: "" },
  });
  const panel = createLibraryPanel(document, {
    library: () => Promise.reject<CharacterLibrary>(new Error("not needed")),
    shelf: { rename, refresh: () => Promise.resolve() },
    sheets: {
      open: () => {},
      closeAll: () => {},
      closeTop: () => false,
      isAnyOpen: () => true,
    },
    state,
    ...{ describe, choose, remove, isSaving, say },
  });
  return {
    panel,
    rename,
    remove,
    say,
    choose,
    describe,
    draw: () => panel.draw(state()),
  };
}

it("the sheet for a name says whose it is, and gives it to that one", async () => {
  let entries = [character("a", "Guide 1", true)];
  const { panel, rename } = panelOf(() => entries);
  const title = document.querySelector("#name-title")!;
  panel.askName("a");
  expect(title.textContent).toBe("A name for Guide 1");
  // A second one is saved meanwhile.
  entries = [character("b", "Pip", false), ...entries];
  document.querySelector<HTMLInputElement>("#name")!.value = "Rita";
  document
    .querySelector("#naming")!
    .dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => expect(rename).toHaveBeenCalledWith("a", "Rita"));
  panel.askName("b");
  expect(title.textContent).toBe("Rename Pip");
});

/**
 * Why this test matters: the rows are made anew after a rename or a delete.
 * Who uses the keyboard would begin at the top of the page each time.
 */
it("the keyboard focus stays in the list when its rows are made anew", () => {
  const all = ["a", "b", "c"].map((id) => character(id, `Guide ${id}`, true));
  let entries = all;
  const { panel, draw } = panelOf(() => entries);
  draw();
  const more = (id: string) =>
    document.querySelector<HTMLElement>(`[data-id="${id}"] .btn`)!;
  more("b").focus();
  entries = [all[0]!, character("b", "Rita", false), all[2]!];
  draw();
  expect(document.activeElement).toBe(more("b"));
  // One that is gone leaves it to the one in its place.
  entries = [all[0]!, all[2]!];
  draw();
  expect(document.activeElement).toBe(more("c"));
  entries = [];
  draw();
  expect(document.activeElement!.id).toBe("new-one");

  // While the sheet for its name is open the focus is there.
  entries = all;
  draw();
  panel.askName("a");
  expect(document.activeElement!.id).toBe("name");
  entries = [character("a", "Rita", false)];
  draw();
  expect(document.activeElement!.id).toBe("name");
  (document.activeElement as HTMLElement).blur();
  document.querySelector("#name-it")!.dispatchEvent(new Event("close"));
  expect(document.activeElement).toBe(more("a"));
});

/**
 * Why this test matters: a new cut takes the place of a character once it is
 * saved. A name that is typed for the old one meanwhile would be refused, and
 * points that are put right on it would be lost with it.
 */
it("one that is being saved gets no name and is neither deleted nor shown", () => {
  const entries = [character("a", "Guide 1", true)];
  const { panel, draw, remove, say, choose } = panelOf(
    () => entries,
    (id) => id === "a",
  );
  draw();
  panel.askName("a");
  expect(document.querySelector("#name-title")!.textContent).toBe("");
  document.querySelector<HTMLElement>('[data-id="a"] .btn')!.click();
  const one = document.querySelector<HTMLDialogElement>("#one")!;
  one.close = () => {};
  document.querySelector<HTMLElement>("#one-delete")!.click();
  expect(remove).not.toHaveBeenCalled();
  document.querySelector<HTMLElement>('[data-id="a"] .open')!.click();
  expect(choose).not.toHaveBeenCalled();
  expect(say).toHaveBeenCalledTimes(3);
  expect(say).toHaveBeenCalledWith(
    "Guide 1 is being saved. Try it again in a moment.",
    true,
  );
});

/**
 * Why this test matters: a description is a paragraph that somebody thought
 * about. Where the browser has no room for it, it is on the page only, and the
 * empty text of the storage must not take its place.
 */
it("a description that found no room is still there when the sheet opens again", () => {
  const { describe } = panelOf(() => []);
  const text = document.querySelector<HTMLTextAreaElement>("#description")!;
  const type = (words: string): void => {
    text.value = words;
    text.dispatchEvent(new Event("input"));
  };
  const open = () => document.querySelector<HTMLElement>("#new-one")!.click();
  const { described } = charactersActions;
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  type("a red fox");
  open();
  expect(describe).toHaveBeenLastCalledWith(described("a red fox"));

  // With room again the words of the other page count, as they do otherwise.
  full.mockRestore();
  type("a red fox in boots");
  keepDescription("a bear");
  open();
  expect(describe).toHaveBeenLastCalledWith(described("a bear"));
});

/**
 * Why this test matters: a prompt without a description draws nobody, and an
 * image AI takes minutes to show that. An idea is one tap away.
 */
it("no prompt is copied without a description, and an idea is one", () => {
  const { describe } = panelOf(() => []);
  const [text, words] = ["#description", "#no-words"].map((id) =>
    document.querySelector<HTMLElement>(id),
  ) as [HTMLTextAreaElement, HTMLElement];
  text.value = " a ";
  document.querySelector<HTMLElement>("#copy-prompt")!.click();
  expect([words.hidden, words.textContent]).toEqual([
    false,
    "Write a few words about your character first. Any idea is fine.",
  ]);
  expect(document.activeElement).toBe(text);
  const ideas = document.querySelector<HTMLDetailsElement>("#ideas")!;
  ideas.open = true;
  ideas.querySelector("button")!.click();
  const idea =
    "a friendly fox park ranger with a green hat, flat cartoon style";
  expect(describe).toHaveBeenLastCalledWith(charactersActions.described(idea));
  expect(storedDescription()).toBe(idea);
  expect([ideas.open, words.hidden]).toEqual([false, true]);
});

/** Why this test matters: a long list goes on below the edge of a phone. */
it("the list says how many there are", () => {
  let entries: CharacterRecord[] = [];
  const { draw } = panelOf(() => entries);
  draw();
  const count = document.querySelector("#how-many")!;
  expect(count.textContent).toBe("");
  entries = [character("a", "Rita", false), character("b", "Pip", false)];
  draw();
  expect(count.textContent).toBe(" (2)");
});
