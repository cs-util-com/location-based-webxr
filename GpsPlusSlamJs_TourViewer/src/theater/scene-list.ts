/**
 * What a list says of a scene without opening it: read from its small files
 * alone. No voice is opened for it.
 *
 * Sidecar: `scene-list.ts.md`.
 */

import {
  keptTakes,
  NEW_SCENE,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import { COPY_FILE } from "./last-copy";
import {
  LOG_FILE,
  REFUSED_FILE,
  SWAP,
  takeIn,
  undecidedOf,
  type Known,
} from "./open-scene";
import {
  isSceneId,
  madeAt,
  markIn,
  PLAY_FILE,
  playInFolder,
} from "./scene-folder";
import { FIGURE_FILE, figureNamed, type OwnFigure } from "./own-figure";
import type { SceneFiles } from "./scene-files";
import { isVoiceFile } from "./take-files";
import { sceneLengthS } from "./timeline";

interface ListedTake extends Pick<NewTake, "takeId" | "startS" | "lengthS"> {
  /** Nobody has decided about it: opening the scene offers it. */
  readonly isWaiting: boolean;
}

/** One who plays, with the takes in the scene and those that wait, in the
 *  order they are played. */
export interface Lane {
  readonly actorId: string;
  readonly libraryId: string;
  /** What it is drawn as, for a figure of the scene's own. */
  readonly figure?: OwnFigure;
  readonly name: string;
  /** Its place among all who can play in the scene, 0-based. */
  readonly place: number;
  readonly takes: readonly ListedTake[];
}

/** What is in a scene. */
export interface SceneContent {
  readonly name: string | null;
  /** The scene that it was made as, when it came from a file. */
  readonly importedFrom: string | null;
  /** Only those who play. */
  readonly lanes: readonly Lane[];
  /** When the last take that is in the scene ends, seconds. */
  readonly lengthS: number;
  /** How many takes wait for a decision. */
  readonly waiting: number;
  /** How much there is in it that this page cannot use: recordings, and scene
   *  files that were put aside. */
  readonly unusable: number;
  /** How many of these are scene files. */
  readonly refused: number;
}

/** Where a scene is open:
 *  - `here`: this page has it. Certain.
 *  - `elsewhere`: another tab had it when the browser was asked. It may have
 *    let go since.
 *  - `no`: none had it then. Another tab may have taken it since.
 *  - `unknown`: the browser does not say. */
export type WhereOpen = "here" | "elsewhere" | "no" | "unknown";

export interface ListedScene extends SceneContent {
  readonly sceneId: string;
  /** When it was made, by the clock of the phone that made it, ms. */
  readonly madeAtMs: number;
  /** When it was taken in from a file; `null` for one that was made here. */
  readonly importedAtMs: number | null;
  readonly open: WhereOpen;
  /** `false`: the disk did not give it this time, or another version of this
   *  page made it. Nothing is known of what is in it. */
  readonly isReadable: boolean;
  /** Another version of this page made it: it stays not readable here. */
  readonly isOtherVersion: boolean;
}

const NOTHING: SceneContent = {
  name: null,
  importedFrom: null,
  lanes: [],
  lengthS: 0,
  waiting: 0,
  unusable: 0,
  refused: 0,
};

const inSilence = (): void => undefined;

/** Whether it has a script, or others play in it than in a new scene. Where
 *  nobody plays, nobody would miss it. */
export const hasCastOrScript = ({
  actors,
  parts,
  typed,
}: TheaterScene): boolean =>
  parts !== undefined ||
  typed !== undefined ||
  (actors.length > 0 &&
    (actors.length !== NEW_SCENE.actors.length ||
      NEW_SCENE.actors.some((one, i) =>
        (["actorId", "libraryId", "name"] as const).some(
          (key) => actors[i]?.[key] !== one[key],
        ),
      )));

/** Whether somebody prepared something in it that is there without a take:
 *  who plays, how one of them sounds, moves or stands, or what they say. */
export const isPrepared = (scene: TheaterScene): boolean =>
  hasCastOrScript(scene) ||
  scene.actors.some(({ base, voice, movement }) =>
    [base, voice, movement].some((one) => one !== undefined),
  );

/** Whether a file beside the takes is one that this page writes itself: the
 *  picture of a figure is in the scene when the play names it. A later version
 *  may have others. */
const isOwn = (name: string): boolean =>
  [PLAY_FILE, LOG_FILE, COPY_FILE].includes(name) ||
  FIGURE_FILE.test(name) ||
  name.endsWith(SWAP);

type Found = NewTake | "nothing" | "unusable";

/** The take in a folder that the scene does not name. Of a voice only the
 *  names of its files are looked at, but for one of a single file: what was
 *  cut off at once may have nothing in it. */
async function foundIn(
  files: Pick<SceneFiles, "list" | "read">,
  play: Known,
  sceneId: string,
  takeId: string,
): Promise<Found> {
  const folder = `${sceneId}/${takeId}`;
  try {
    const names = (await files.list(folder)).files;
    const isLong = names.filter(isVoiceFile).length > 1;
    const found = await takeIn(play, takeId, {
      names: () => Promise.resolve(names),
      read(name) {
        if (!names.includes(name)) return Promise.resolve(null);
        if (isLong && isVoiceFile(name)) {
          return Promise.resolve(new Blob(["voice"]));
        }
        return files.read(`${folder}/${name}`);
      },
    });
    if (!("reason" in found)) return found.offer;
    return found.reason === "empty" ? "nothing" : "unusable";
  } catch {
    return "unusable";
  }
}

/** The figure of the scene's own that `libraryId` names, if there is one. */
function figureOf(figures: TheaterScene["figures"], libraryId: string) {
  const figure = figureNamed(figures, libraryId);
  return figure === undefined ? {} : { figure };
}

/** Who plays, with the takes that are in the scene and those that wait. Who was
 *  taken out and has a take that waits is where opening the scene brings them
 *  back to. */
export function lanesOf(
  {
    actors,
    figures,
    removed = [],
  }: Pick<TheaterScene, "actors" | "figures" | "removed">,
  kept: readonly NewTake[],
  waiting: readonly NewTake[],
): Lane[] {
  const all = [
    ...kept.map((take) => ({ ...take, isWaiting: false })),
    ...waiting.map((take) => ({ ...take, isWaiting: true })),
  ].sort((a, b) => a.startS - b.startS);
  const everybody: TheaterScene["actors"][number][] = [...actors];
  for (const one of removed) {
    const { actorId, place } = one;
    if (waiting.some((take) => take.actorId === actorId)) {
      everybody.splice(place, 0, one);
    }
  }
  const lanes = everybody.map(({ actorId, libraryId, name }, place) => ({
    ...{ actorId, libraryId, name },
    ...figureOf(figures, libraryId),
    place,
    takes: all
      .filter((take) => take.actorId === actorId)
      .map(({ takeId, startS, lengthS, isWaiting }) => ({
        takeId,
        startS,
        lengthS,
        isWaiting,
      })),
  }));
  return lanes.filter((lane) => lane.takes.length > 0);
}

/** What is in the scene; `null` when nothing is that anybody would miss, or
 *  when it is marked as none. Rejects when the disk does not give it, and with
 *  an `OtherVersion`. */
export async function contentOf(
  files: Pick<SceneFiles, "list" | "read">,
  sceneId: string,
): Promise<SceneContent | null> {
  const { folders, files: names } = await files.list(sceneId);
  if (markIn(names) !== undefined) return null;
  const play = await playInFolder(files, sceneId, inSilence);
  const { scene } = play;
  const found = await Promise.all(
    undecidedOf(play, folders).map((takeId) =>
      foundIn(files, play, sceneId, takeId),
    ),
  );
  const waiting = found.filter((one) => typeof one !== "string");
  const refused =
    names.filter((name) => REFUSED_FILE.test(name)).length +
    (play.refused === null ? 0 : 1);
  const unusable = found.filter((one) => one === "unusable").length + refused;
  const { name = null, importedFrom = null } = scene;
  const isEmpty = scene.takes.length + waiting.length + unusable === 0;
  const isUntouched = name === null && !isPrepared(scene);
  if (isEmpty && isUntouched && names.every(isOwn)) return null;
  const kept = keptTakes(scene);
  return {
    name,
    importedFrom,
    lanes: lanesOf(scene, kept, waiting),
    lengthS: sceneLengthS(kept),
    waiting: waiting.length,
    unusable,
    refused,
  };
}

/** The entry of the list; `content` is `null` for one that cannot be read. */
export function listed(
  sceneId: string,
  content: SceneContent | null,
  open: WhereOpen,
): ListedScene {
  const { importedFrom } = content ?? NOTHING;
  const origin = importedFrom ?? sceneId;
  return {
    ...(content ?? NOTHING),
    sceneId,
    // An origin that tells no time is one of a page with other names.
    madeAtMs: madeAt(isSceneId(origin) ? origin : sceneId),
    importedAtMs: importedFrom === null ? null : madeAt(sceneId),
    open,
    isReadable: content !== null,
    isOtherVersion: false,
  };
}
