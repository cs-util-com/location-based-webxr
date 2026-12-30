// @vitest-environment jsdom
/**
 * Why this test matters: another character can come onto the canvas while the
 * sheet for a name is open. Who does not read whose name it is gives it to the
 * wrong one.
 */
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

import type { CharacterLibrary } from "../../characters/character-library";
import type { CharacterRecord } from "../../characters/character-record";
import { createLibraryPanel } from "./library-panel";

const character = (libraryId: string, name: string, autoName: boolean) =>
  ({ libraryId, name, autoName }) as CharacterRecord;

it("the sheet for a name says whose it is, and gives it to that one", async () => {
  const page = readFileSync("theater-skeleton.html", "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  let entries = [character("a", "Guide 1", true)];
  const rename = vi.fn(() => Promise.resolve(character("a", "Rita", false)));
  const panel = createLibraryPanel(document, {
    library: () => Promise.reject<CharacterLibrary>(new Error("not needed")),
    shelf: { rename, refresh: () => Promise.resolve() },
    sheets: { open: () => {}, closeAll: () => {}, isAnyOpen: () => true },
    state: () => ({
      ...{ entries, trouble: "", leaving: [], made: [], description: "" },
    }),
    ...{ describe: () => {}, choose: () => {}, remove: () => {} },
    say: () => {},
  });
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
