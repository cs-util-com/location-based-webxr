/**
 * A play as it is stored, in the version after the one that kept takes and
 * the scene in one: a take is a recording and whatever belongs to its own
 * seconds; a clip says which part of a take plays, and when. What the page
 * works with is a `TheaterScene`, in which each take has its one clip.
 *
 * Sidecar: `play-file.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import {
  isPlainId,
  parseTheaterScene,
  type TheaterScene,
} from "../theater-document";
import { clipSecond, endSecond, pausesIn, type Pause } from "./clip-time";
import type { ScriptPart } from "./play-script";

/** The version of a play's file that this page writes. */
export const PLAY_VERSION = 2;

type SceneTake = TheaterScene["takes"][number];
type SceneActor = TheaterScene["actors"][number];

/** One figure of the play. */
interface CastEntry extends Omit<SceneActor, "libraryId"> {
  /** How it is drawn; without it the figure is only a name. */
  readonly libraryId?: string;
}

/** A recording. Every second in it is one of the recording. */
interface PlayTake extends Omit<
  SceneTake,
  "startS" | "lengthS" | "fromS" | "pauses" | "clipId" | "status"
> {
  /** How long its recording is, as far as that is known. */
  readonly recordedS?: number;
}

/** A part of a take in the scene, or in the bin. */
interface PlayClip {
  readonly clipId: string;
  readonly takeId: string;
  /** Seconds of the recording. */
  readonly fromS: number;
  readonly toS: number;
  /** Second of the scene. */
  readonly startS: number;
  readonly status: SceneTake["status"];
  readonly pauses?: readonly Pause[];
}

interface PlayFile {
  readonly version: typeof PLAY_VERSION;
  readonly playId: string;
  readonly name?: string;
  readonly importedFrom?: string;
  readonly cast: readonly CastEntry[];
  readonly takes: readonly PlayTake[];
  readonly clips: readonly PlayClip[];
  readonly parts?: readonly ScriptPart[];
}

/** What a play's file says beside the scene. */
export interface PlayFacts {
  /** The name of the play for whoever handed it over. It stays the same
   *  through every file, while each import is a scene of its own. */
  readonly playId: string;
  /** How long the recordings are, by their takes; without those of which
   *  nobody knows. */
  readonly recorded: ReadonlyMap<string, number>;
}

export interface Play extends Omit<PlayFacts, "playId"> {
  readonly scene: TheaterScene;
  /** `null`: the file does not say it in a way that can be used. */
  readonly playId: string | null;
}

/** There is a play, and this page is too old to hold all of it: its file must
 *  neither be put aside nor written over. The message can be shown. */
export class NewerPlay extends Error {
  constructor() {
    super(
      "This scene was made by a newer version of this page. Load the page again.",
    );
  }
}

/** What the scene has in place of a `libraryId` for a figure that is only a
 *  name: no library knows it, so it is drawn as one that is missing. */
export const NO_FIGURE = "none:name";

type Fields = Readonly<Record<string, unknown>>;

function listIn(file: Fields, key: string): readonly Fields[] {
  const list = file[key];
  if (!Array.isArray(list)) throw new Error(`play: ${key} is not a list`);
  return list.map((one: unknown, i) => {
    if (isJsonObject(one)) return one;
    throw new Error(`play: ${key} ${i + 1} is not an object`);
  });
}

/** The time of a clip as the scene has it. Throws where any of it is broken:
 *  the clip would play something else, or at another time. */
function timeOf(clip: Fields, at: string): Fields {
  const { fromS, toS, startS } = clip;
  const pauses = pausesIn(clip["pauses"] ?? []);
  if (!isFiniteNumber(fromS) || !isFiniteNumber(toS) || toS <= fromS) {
    throw new Error(`${at} has no usable seconds`);
  }
  if (pauses === null) throw new Error(`${at} has no usable pauses`);
  return { startS, lengthS: clipSecond({ fromS, pauses }, toS), fromS, pauses };
}

/** The takes as the scene has them, in the order of the clips. */
function takesOf(file: Fields, leftOut: (where: string) => void): Fields[] {
  const takes = new Map(listIn(file, "takes").map((o) => [o["takeId"], o]));
  if (takes.size !== listIn(file, "takes").length) {
    throw new Error("play: two takes have the same takeId");
  }
  const clips = listIn(file, "clips");
  const played = new Set(clips.map((clip) => clip["takeId"]));
  if (new Set(clips.map((clip) => clip["clipId"])).size < clips.length) {
    throw new Error("play: two clips have the same clipId");
  }
  if (played.size < clips.length) throw new NewerPlay();
  for (const takeId of takes.keys()) {
    if (!played.has(takeId)) leftOut(`take ${String(takeId)} without a clip`);
  }
  return clips.map((clip, i) => {
    const at = `play: clip ${i + 1}`;
    const { clipId, takeId, status } = clip;
    const take = takes.get(takeId);
    if (take === undefined) throw new Error(`${at} has no take`);
    if (!isPlainId(clipId)) throw new Error(`${at} has no usable clipId`);
    return {
      ...take,
      ...timeOf(clip, at),
      clipId: clipId === takeId ? undefined : clipId,
      status,
    };
  });
}

/** The play in the parsed value of its file. Throws an `Error` that says why
 *  it is none, and a `NewerPlay` for one that this page cannot hold; what
 *  only lacks something is taken without it, and `leftOut` hears of that. */
export function playIn(value: unknown, leftOut: (where: string) => void): Play {
  if (!isJsonObject(value)) throw new Error("play: not an object");
  const { version, playId = null, name, importedFrom, parts } = value;
  if (isFiniteNumber(version) && version > PLAY_VERSION) throw new NewerPlay();
  if (version !== PLAY_VERSION) {
    throw new Error(`play: unknown version ${JSON.stringify(version)}`);
  }
  const actors = listIn(value, "cast").map((one) => ({
    ...one,
    libraryId: one["libraryId"] ?? NO_FIGURE,
  }));
  const takes = takesOf(value, leftOut);
  const scene = parseTheaterScene(
    { version: 1, name, importedFrom, actors, takes, parts },
    leftOut,
  );
  if (playId !== null && !isPlainId(playId)) leftOut("playId");
  const recorded = new Map<string, number>();
  for (const { takeId } of scene.takes) {
    const recordedS = takes.find((o) => o["takeId"] === takeId)?.["recordedS"];
    if (isFiniteNumber(recordedS) && recordedS > 0) {
      recorded.set(takeId, recordedS);
    } else if ((recordedS ?? null) !== null) {
      leftOut(`recordedS of take ${takeId}`);
    }
  }
  return { scene, playId: isPlainId(playId) ? playId : null, recorded };
}

/** The text of the file of `scene`. */
export function playText(
  scene: TheaterScene,
  { playId, recorded }: PlayFacts,
): string {
  const { name, importedFrom, actors, parts } = scene;
  const takes: PlayTake[] = [];
  const clips: PlayClip[] = [];
  for (const one of scene.takes) {
    const { startS, lengthS: _, fromS, pauses, clipId, status, ...take } = one;
    const recordedS = recorded.get(take.takeId);
    takes.push({ ...take, ...(recordedS !== undefined && { recordedS }) });
    clips.push({
      clipId: clipId ?? take.takeId,
      takeId: take.takeId,
      fromS: fromS ?? 0,
      toS: endSecond(one),
      startS,
      status,
      ...(pauses && { pauses }),
    });
  }
  const file: PlayFile = {
    version: PLAY_VERSION,
    playId,
    ...(name !== undefined && { name }),
    ...(importedFrom !== undefined && { importedFrom }),
    cast: actors.map(({ libraryId, ...actor }) => ({
      ...actor,
      ...(libraryId !== NO_FIGURE && { libraryId }),
    })),
    takes,
    clips,
    ...(parts && { parts }),
  };
  return JSON.stringify(file);
}
