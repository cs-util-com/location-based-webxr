/**
 * Every way the desktop's page changes the open tour, each with what it
 * answers while the draft question is open (`edit-lock.ts`'s `askFirst`):
 * the shell's commands and the 3D view's. The session's own methods have
 * their table beside them (`editor-session.ts`). A command added to one of
 * these interfaces does not compile before it is decided here.
 *
 * @see edit-entrances.ts.md
 */
import type { Editor3dEdits } from "../editor3d/editor3d-view.js";
import { PASSES, type HeldAnswers } from "./edit-lock.js";
import type {
  EditorShellDeps,
  TypedEditOutcome,
} from "./editor-shell/editor-shell.js";

const nothing = (): void => undefined;
const no = (): boolean => false;
const refused = (): TypedEditOutcome => "refused";
const refusedLater = (): Promise<TypedEditOutcome> =>
  Promise.resolve("refused");

/** The stations' and the selection's commands of the shell. */
export const HELD_STATIONS: HeldAnswers<EditorShellDeps["stations"]> = {
  add: nothing,
  reorder: nothing,
  moveChild: no,
  split: nothing,
  duplicate: nothing,
  remove: nothing,
};

/** Copy only fills the clipboard. A cut is the first half of a move. */
export const HELD_CLIPBOARD: HeldAnswers<EditorShellDeps["clipboard"]> = {
  copy: PASSES,
  cut: nothing,
  paste: nothing,
};

/** The inspector's writes, the add menus and the file pickers. */
export const HELD_EDITS: HeldAnswers<EditorShellDeps["edits"]> = {
  narration: PASSES,
  voiceMaxBytes: PASSES,
  station: refused,
  text: refused,
  block: refused,
  view: refused,
  pictureTag: refused,
  pictureViewpoint: refused,
  model: refused,
  scene: refused,
  groundItems: refused,
  addItem: nothing,
  addStory: nothing,
  addToStory: nothing,
  addStepToStory: nothing,
  addCharacter: nothing,
  storyTitle: refused,
  storyAdvance: refused,
  storyStep: refused,
  editNarration: refusedLater,
  replaceFile: nothing,
  poster: refusedLater,
};

/** The folders' commands, which dispatch without the session. */
export const HELD_FOLDERS: HeldAnswers<EditorShellDeps["folders"]> = {
  group: () => null,
  ungroup: () => null,
  moveInto: no,
  rename: no,
  reorder: no,
  pivotToCentre: no,
};

/** What the 3D view asks of the page. A gesture asks `mayEdit` before it
 *  starts, so `commit` is the second line there. */
export const HELD_SCENE_EDITS: HeldAnswers<Editor3dEdits> = {
  mayEdit: PASSES,
  select: PASSES,
  say: PASSES,
  groundMenu: PASSES,
  objectMenu: PASSES,
  keysFree: PASSES,
  commit: no,
  model: no,
  remove: nothing,
  duplicate: nothing,
};
