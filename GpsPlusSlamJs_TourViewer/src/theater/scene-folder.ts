/**
 * What the store, the list and the import have to agree about: how the folder
 * of a scene is called, when it is none that may be opened, and how its files
 * are read.
 *
 * Sidecar: `scene-folder.ts.md`.
 */

import { NEW_SCENE, type TheaterScene } from "../theater-document";
import { withUsableSettings } from "./actor-settings";
import { OtherVersion, playIn, type Play, type PlayFacts } from "./play-file";
import type { SceneFiles } from "./scene-files";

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

/** Holds the play. */
export const PLAY_FILE = "play.json";
/** Held it in the versions before, which this page does not read. */
export const OLD_FILE = "scene.json";

type LeftOut = (where: string) => void;

/** The play in the text of its file as this page can use it. Throws an `Error`
 *  that says why it is none, and an `OtherVersion` where another version of
 *  this page made it; `leftOut` hears of what is not usable. `isStrict` as
 *  `playIn` has it: a file from elsewhere has no take to offer again. */
export function playOf(text: string, leftOut: LeftOut, isStrict = false): Play {
  const play = playIn(JSON.parse(text), leftOut, isStrict);
  return { ...play, scene: withUsableSettings(play.scene, leftOut) };
}

/** What the files of a folder say. */
interface FolderPlay extends PlayFacts {
  readonly scene: TheaterScene;
  /** The file, where it holds no play or not all of it as it should, and why.
   *  There has to be a copy before it is written over. */
  readonly refused: { readonly file: Blob; readonly reason: string } | null;
}

/** The play of the folder `sceneId`, without a change to it; a new one where
 *  the file holds none. Rejects when the disk does not give it, and with an
 *  `OtherVersion`. */
export async function playInFolder(
  files: Pick<SceneFiles, "read">,
  sceneId: string,
  leftOut: LeftOut,
): Promise<FolderPlay> {
  const none = { scene: NEW_SCENE, playId: sceneId, recorded: new Map() };
  const file = await files.read(`${sceneId}/${PLAY_FILE}`);
  if (file === null || file.size === 0) {
    const old = await files.read(`${sceneId}/${OLD_FILE}`);
    if (old !== null) throw new OtherVersion("older");
    // It was made and never written.
    return { ...none, refused: null };
  }
  const text = await file.text();
  try {
    const { lost, ...play } = playOf(text, leftOut);
    const [reason] = lost;
    const refused = reason === undefined ? null : { file, reason };
    return { ...play, playId: play.playId ?? sceneId, refused };
  } catch (e) {
    if (e instanceof OtherVersion) throw e;
    const reason = e instanceof Error ? e.message : String(e);
    return { ...none, refused: { file, reason } };
  }
}
