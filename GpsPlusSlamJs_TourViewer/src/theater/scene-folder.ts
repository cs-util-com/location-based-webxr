/**
 * What the store, the list and the import have to agree about: how the folder
 * of a scene is called, when it is none that may be opened, and how its files
 * are read.
 *
 * Sidecar: `scene-folder.ts.md`.
 */

import {
  NEW_SCENE,
  parseTheaterScene,
  withLeft,
  type TheaterScene,
} from "../theater-document";
import { withUsableSettings } from "./actor-settings";
import { keptAlone } from "./kept-alone";
import { NewerPlay, playIn, type Play, type PlayFacts } from "./play-file";
import type { SceneFiles } from "./scene-files";
import { readMovement, type StoredMovement } from "./take-files";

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
/** Held it before there was a `PLAY_FILE`, and is read where there is no other.
 *  A page of before reads nothing else: once the play is taken over there is
 *  no take in it that such a page would delete with its bin. */
export const SCENE_FILE = "scene.json";
/** `SCENE_FILE` as it was when the play was taken over, byte for byte. That it
 *  is there says that the `PLAY_FILE` was written. */
export const BEFORE_FILE = "scene-before.json";

type LeftOut = (where: string) => void;

/** `scene` as this page can use it. */
const usable = (scene: TheaterScene, leftOut: LeftOut): TheaterScene =>
  withUsableSettings(
    { ...scene, takes: scene.takes.map((take) => withLeft(scene, take)) },
    leftOut,
  );

/** The play in the text of a file called `name`, one of the two above. Throws
 *  an `Error` that says why it is none, and a `NewerPlay` where a later page
 *  made it; `leftOut` hears of what is not usable. `isStrict` as `playIn` has
 *  it: a file from elsewhere has no take to offer again. */
export function playOf(
  name: string,
  text: string,
  leftOut: LeftOut,
  isStrict = false,
): Play {
  const value: unknown = JSON.parse(text);
  if (name === PLAY_FILE) {
    const play = playIn(value, leftOut, isStrict);
    return { ...play, scene: usable(play.scene, leftOut) };
  }
  const scene = usable(parseTheaterScene(value, leftOut), leftOut);
  return { scene, playId: null, recorded: new Map(), lost: [] };
}

/** A play without a name for others is called as the scene that it was made
 *  as: the same one in each of its files. */
export const playIdOf = (
  { playId, scene }: Pick<Play, "playId" | "scene">,
  sceneId: string,
): string => playId ?? scene.importedFrom ?? sceneId;

/** Reads how the takes of the folder `sceneId` move. */
export const movementsIn =
  (files: Pick<SceneFiles, "read">, sceneId: string) =>
  (takeId: string): Promise<StoredMovement | null> =>
    readMovement((name) => files.read(`${sceneId}/${takeId}/${name}`));

/** Where a play is looked for, one after the other. */
const FILES = [PLAY_FILE, SCENE_FILE, BEFORE_FILE] as const;

/** What the files of a folder say. */
interface FolderPlay extends PlayFacts {
  readonly scene: TheaterScene;
  /** The file it is from; `null`: none holds a play, and it is a new one. */
  readonly from: (typeof FILES)[number] | null;
  /** The files that hold none, or not all of it as they should, and why. Of
   *  each there has to be a copy before it is written over. Empty for one that
   *  is gone. */
  readonly refused: readonly {
    readonly name: string;
    readonly file: Blob;
    readonly reason: string;
  }[];
}

/** The play of the folder `sceneId`, without a change to it. One that is from
 *  another file than it should be is older than what was seen last, and comes
 *  without its bin: a take may have come back from there since, and is offered
 *  again. Rejects when the disk does not give it, and with a `NewerPlay`. */
export async function playInFolder(
  files: Pick<SceneFiles, "read">,
  sceneId: string,
  leftOut: LeftOut,
): Promise<FolderPlay> {
  const refused: FolderPlay["refused"][number][] = [];
  const read = (name: string) => files.read(`${sceneId}/${name}`);
  async function movementIn(takeId: string): Promise<StoredMovement | null> {
    const movement = await movementsIn(
      files,
      sceneId,
    )(takeId).catch(() => null);
    // What goes on from it may stand elsewhere without it.
    if (movement === null) leftOut(`movement of take ${takeId}`);
    return movement;
  }
  for (const name of FILES) {
    const file = await read(name);
    if (file === null || file.size === 0) {
      // An empty one was made and never written, unless there is what is made
      // after that.
      if (name === PLAY_FILE && (await read(BEFORE_FILE)) !== null) {
        const reason = "play: nothing is left of it";
        refused.push({ name, file: file ?? new Blob([]), reason });
      }
      continue;
    }
    const text = await file.text();
    try {
      const play = playOf(name, text, leftOut);
      const playId = playIdOf(play, sceneId);
      const isLate = refused.length > 0;
      const scene = isLate
        ? await keptAlone(play.scene, movementIn)
        : play.scene;
      const [reason] = play.lost;
      if (reason !== undefined) refused.push({ name, file, reason });
      return { ...play, scene, playId, from: name, refused };
    } catch (e) {
      if (e instanceof NewerPlay) throw e;
      const reason = e instanceof Error ? e.message : String(e);
      refused.push({ name, file, reason });
    }
  }
  const nobody = { scene: NEW_SCENE, playId: sceneId, recorded: new Map() };
  return { ...nobody, from: null, refused };
}
