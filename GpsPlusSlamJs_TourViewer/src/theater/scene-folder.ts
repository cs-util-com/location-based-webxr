/**
 * What the store, the list and the import have to agree about: how the folder
 * of a scene is called, when it is none that may be opened, and how its file
 * is read.
 *
 * Sidecar: `scene-folder.ts.md`.
 */

import { parseTheaterScene, type TheaterScene } from "../theater-document";
import { withUsableSettings } from "./actor-settings";

/** A folder that holds this file is a scene somebody deleted, whatever else
 *  is still in it. */
export const DELETED_FILE = "scene-deleted";
/** The same for one that is still being written from a file: nothing says yet
 *  that all of it is there. */
export const IMPORTING_FILE = "scene-importing";

/** The file among `names` that says that the folder is no scene. */
export const markIn = (names: readonly string[]): string | undefined =>
  [DELETED_FILE, IMPORTING_FILE].find((mark) => names.includes(mark));

/** A folder's name says when it was made; later ones sort after earlier. */
const NAME = /^[0-9a-z]{9}-[0-9a-z]{4}$/;
const TIME_DIGITS = 9;
const TAIL_DIGITS = 4;

const inDigits = (n: number, length: number): string =>
  Math.floor(n).toString(36).padStart(length, "0");

export const isSceneId = (name: string): boolean => NAME.test(name);

/** When the scene was made, by the clock of the phone that made it. */
export const madeAt = (sceneId: string): number =>
  parseInt(sceneId.slice(0, TIME_DIGITS), 36);

/** A new name after all of `names`, also when the clock was set back. */
export function nameAfter(
  names: Iterable<string>,
  now: number,
  random: number,
): string {
  const times = [...names].filter(isSceneId).map(madeAt);
  const time = Math.max(now, ...times.map((t) => t + 1));
  const tail = random * 36 ** TAIL_DIGITS;
  return `${inDigits(time, TIME_DIGITS)}-${inDigits(tail, TAIL_DIGITS)}`;
}

/** The scene in the text of its file, as this page can use it. Throws an
 *  `Error` that says why it is none; `leftOut` hears of what is not usable. */
export const sceneIn = (
  text: string,
  leftOut: (where: string) => void,
): TheaterScene =>
  withUsableSettings(parseTheaterScene(JSON.parse(text), leftOut), leftOut);
