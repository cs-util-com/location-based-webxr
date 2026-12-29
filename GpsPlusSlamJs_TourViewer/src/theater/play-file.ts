/**
 * A play as it is stored: a take is a recording and whatever belongs to its
 * own seconds; a clip says which part of a take plays, and when. What the page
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
  type WaitingTake,
} from "../theater-document";
import { clipSecond, endSecond, pausesIn, type Pause } from "./clip-time";
import type { OwnFigure } from "./own-figure";
import type { ScriptPart } from "./play-script";

/** The version of a play's file goes by what is in it: the lowest that has all
 *  of it. A page of before still opens each play that it knows all of, and
 *  refuses every other one, which it would store without the rest. */
const PLAIN = 2;
/** With figures of its own or removed actors. */
const WITH_FIGURES = 3;
/** With a text that waits. */
const WITH_TYPED = 4;
/** With a figure that is drawn from behind, whatever else is in it. */
const WITH_BACK = 5;
/** With a take whose figure was led, whatever else is in it; the highest that
 *  this page reads. */
const WITH_LED = 6;
const VERSIONS = [
  PLAIN,
  WITH_FIGURES,
  WITH_TYPED,
  WITH_BACK,
  WITH_LED,
] as const;
type PlayVersion = (typeof VERSIONS)[number];

type SceneTake = TheaterScene["takes"][number];
type SceneActor = TheaterScene["actors"][number];
type RemovedActor = NonNullable<TheaterScene["removed"]>[number];

/** One figure of the play. */
interface CastEntry extends Omit<SceneActor, "libraryId"> {
  /** How it is drawn; without it the figure is only a name. */
  readonly libraryId?: string;
}

/** One that was taken out, which an undo or a take in the bin brings back. */
type RemovedEntry = CastEntry & Pick<RemovedActor, "place">;

/** A recording. Every second in it is one of the recording. */
interface PlayTake extends Omit<
  SceneTake,
  "startS" | "lengthS" | "fromS" | "pauses" | "clipId" | "status"
> {
  /** How long its recording is, as far as that is known. */
  readonly recordedS?: number;
}

/** What a clip is of which nobody has decided yet whether it plays. */
const WAITS = "waiting";

/** A part of a take in the scene, in the bin, or waiting for its decision. */
interface PlayClip {
  readonly clipId: string;
  readonly takeId: string;
  /** Seconds of the recording. */
  readonly fromS: number;
  readonly toS: number;
  /** Second of the scene. */
  readonly startS: number;
  readonly status: SceneTake["status"] | typeof WAITS;
  readonly pauses?: readonly Pause[];
  /** Of one that waits, once something was moved: the takes that it replaces
   *  when it is kept. */
  readonly over?: readonly string[];
}

interface PlayFile {
  readonly version: PlayVersion;
  readonly playId: string;
  readonly name?: string;
  readonly importedFrom?: string;
  readonly cast: readonly CastEntry[];
  readonly removed?: readonly RemovedEntry[];
  readonly figures?: readonly OwnFigure[];
  readonly takes: readonly PlayTake[];
  readonly clips: readonly PlayClip[];
  readonly parts?: readonly ScriptPart[];
  /** What somebody typed that is no script yet. */
  readonly typed?: string;
}

/** What a play's file says beside the scene. */
export interface PlayFacts {
  /** The name of the play for whoever handed it over. It stays the same
   *  through every file, while each import is a scene of its own. */
  readonly playId: string;
  /** How long the recordings are, by their takes; without those of which
   *  nobody knows. */
  readonly recorded: ReadonlyMap<string, number>;
  /** The takes that wait for a decision, in the order in which they are
   *  offered. None of them is in the scene. */
  readonly waiting?: readonly WaitingTake[];
}

export interface Play extends Required<Omit<PlayFacts, "playId">> {
  readonly scene: TheaterScene;
  /** `null`: the file does not say it in a way that can be used. */
  readonly playId: string | null;
  /** Why takes that nobody had put into the bin are not in the scene (their
   *  clip is broken, or there is none), and which words of the script or of a
   *  take and which own figures are not. Once the scene is stored they are gone from the file, with
   *  all that it says of them. */
  readonly lost: readonly string[];
}

const MADE_BY = {
  newer:
    "This scene was made by a newer version of this page. Load the page again.",
  older:
    "This scene was made by an older version of this page. It cannot be opened any more.",
} as const;

/** There is a play, and this page cannot hold it: its file must neither be put
 *  aside nor written over. The message can be shown. */
export class OtherVersion extends Error {
  readonly is: keyof typeof MADE_BY;
  constructor(is: keyof typeof MADE_BY) {
    super(MADE_BY[is]);
    this.is = is;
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

/** What a clip that waits says of the takes it replaces. */
function overIn(
  { over = null, takeId }: Fields,
  leftOut: (where: string) => void,
): Pick<WaitingTake, "over"> {
  if (over === null) return {};
  if (Array.isArray(over) && over.every(isPlainId)) return { over };
  leftOut(`over of take ${String(takeId)}`);
  return {};
}

/** What a clip in the bin is. */
const BINNED: readonly unknown[] = ["dropped", "replaced", "deleted"];

/** The takes as the scene has them, in the order of the clips. A clip that is
 *  broken is left out, and its take with it; it is refused with all the others
 *  where `isStrict`, unless it is in the bin. */
function takesOf(
  file: Fields,
  leftOut: (where: string) => void,
  isStrict: boolean,
): {
  readonly takes: Fields[];
  /** The clips that wait for a decision, by their takes. */
  readonly waits: ReadonlyMap<unknown, Fields>;
  readonly lost: string[];
} {
  const takes = new Map(listIn(file, "takes").map((o) => [o["takeId"], o]));
  if (takes.size !== listIn(file, "takes").length) {
    throw new Error("play: two takes have the same takeId");
  }
  const { clips } = file;
  if (!Array.isArray(clips)) throw new Error("play: clips is not a list");
  const all = clips.map((one: unknown): Fields =>
    isJsonObject(one) ? one : {},
  );
  const ofTakes = all.map((o) => o["takeId"]).filter((id) => takes.has(id));
  const played = new Set(ofTakes);
  if (played.size < ofTakes.length) throw new OtherVersion("newer");
  const lost: string[] = [];
  for (const takeId of takes.keys()) {
    if (played.has(takeId)) continue;
    const why = `take ${String(takeId)} without a clip`;
    lost.push(why);
    leftOut(why);
  }
  // Broken actors are no fault of a clip.
  const alone = { actors: actorsOf(file, "cast"), removed: removedOf(file) };
  parseTheaterScene({ ...alone, takes: [] });
  const takeOf = (clip: Fields, i: number): Fields => {
    const at = `play: clip ${i + 1}`;
    const { clipId, takeId, status } = clip;
    const known = takes.get(takeId);
    if (known === undefined) throw new Error(`${at} has no take`);
    if (!isPlainId(clipId)) throw new Error(`${at} has no usable clipId`);
    if (all.findIndex((o) => o["clipId"] === clipId) < i) {
      throw new Error(`${at} has the clipId of another`);
    }
    const take = {
      ...known,
      ...timeOf(clip, at),
      clipId: clipId === takeId ? undefined : clipId,
      // By the rules of a scene it is one that does not play.
      status: status === WAITS ? "dropped" : status,
    };
    parseTheaterScene({ ...alone, takes: [take] });
    return take;
  };
  const whole = all.flatMap((clip, i) => {
    try {
      return [takeOf(clip, i)];
    } catch (e) {
      const isMissed = !BINNED.includes(clip["status"]);
      if (isStrict && isMissed) throw e;
      const why = e instanceof Error ? e.message : String(e);
      if (isMissed) lost.push(why);
      leftOut(`clip ${i + 1}: ${why}`);
      return [];
    }
  });
  const undecided = all.filter((clip) => clip["status"] === WAITS);
  const waits = new Map(undecided.map((clip) => [clip["takeId"], clip]));
  return { takes: whole, waits, lost };
}

/** The actors in a list of the file, as the scene has them. */
const actorsOf = (file: Fields, key: "cast" | "removed"): Fields[] =>
  listIn(file, key).map((one) => ({
    ...one,
    libraryId: one["libraryId"] ?? NO_FIGURE,
  }));
const removedOf = (file: Fields): Fields[] =>
  (file["removed"] ?? null) === null ? [] : actorsOf(file, "removed");

/** An actor as the file has it. */
const entryOf = <A extends SceneActor>({
  libraryId,
  ...actor
}: A): Omit<A, "libraryId"> & Pick<CastEntry, "libraryId"> => ({
  ...actor,
  ...(libraryId !== NO_FIGURE && { libraryId }),
});

/** The play in the parsed value of its file. Throws an `Error` that says why
 *  it is none, and an `OtherVersion` for one that this page cannot hold; what
 *  only lacks something is taken without it, and `leftOut` hears of that. So
 *  is a broken clip, whose take can be offered again; where `isStrict` only
 *  one in the bin is. */
export function playIn(
  value: unknown,
  leftOut: (where: string) => void,
  isStrict = false,
): Play {
  if (!isJsonObject(value)) throw new Error("play: not an object");
  const { version, playId = null, name, importedFrom } = value;
  const { parts, typed } = value;
  if (!VERSIONS.some((one) => one === version)) {
    if (isFiniteNumber(version)) {
      throw new OtherVersion(version < PLAIN ? "older" : "newer");
    }
    throw new Error(`play: unknown version ${JSON.stringify(version)}`);
  }
  const actors = actorsOf(value, "cast");
  const removed = removedOf(value);
  const { figures } = value;
  const { takes, waits, lost } = takesOf(value, leftOut, isStrict);
  const all = parseTheaterScene(
    { name, importedFrom, actors, removed, figures, takes, parts, typed },
    (where, what) => {
      if (what !== undefined) lost.push(where);
      leftOut(where);
    },
  );
  if (playId !== null && !isPlainId(playId)) leftOut("playId");
  const recorded = new Map<string, number>();
  for (const { takeId } of all.takes) {
    const recordedS = takes.find((o) => o["takeId"] === takeId)?.["recordedS"];
    if (isFiniteNumber(recordedS) && recordedS > 0) {
      recorded.set(takeId, recordedS);
    } else if ((recordedS ?? null) !== null) {
      leftOut(`recordedS of take ${takeId}`);
    }
  }
  const waiting = all.takes.flatMap(({ status: _status, ...take }) => {
    const clip = waits.get(take.takeId);
    return clip ? [{ ...take, ...overIn(clip, leftOut) }] : [];
  });
  return {
    scene: { ...all, takes: all.takes.filter((o) => !waits.has(o.takeId)) },
    playId: isPlainId(playId) ? playId : null,
    recorded,
    waiting,
    lost,
  };
}

/** The lowest version that says all of the scene and of the takes that wait. */
function versionOf(
  { removed, figures, typed, takes }: TheaterScene,
  waiting: readonly WaitingTake[],
): PlayVersion {
  if ([...takes, ...waiting].some((take) => take.isLed)) return WITH_LED;
  if (figures?.some((figure) => figure.hasBack)) return WITH_BACK;
  if (typed !== undefined) return WITH_TYPED;
  return removed?.length || figures?.length ? WITH_FIGURES : PLAIN;
}

/** The text of the file of `scene`. */
export function playText(
  scene: TheaterScene,
  { playId, recorded, waiting = [] }: PlayFacts,
): string {
  const { name, importedFrom, actors, removed, figures } = scene;
  const { parts, typed } = scene;
  const takes: PlayTake[] = [];
  const clips: PlayClip[] = [];
  const undecided = waiting.map(
    (take) => ({ ...take, status: WAITS }) as const,
  );
  for (const one of [...scene.takes, ...undecided]) {
    const { startS, lengthS: _, fromS, pauses, clipId, status, ...rest } = one;
    const { over, ...take }: Omit<WaitingTake, "startS" | "lengthS"> = rest;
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
      ...(over && { over }),
    });
  }
  const file: PlayFile = {
    version: versionOf(scene, waiting),
    playId,
    ...(name !== undefined && { name }),
    ...(importedFrom !== undefined && { importedFrom }),
    cast: actors.map(entryOf),
    ...(removed && { removed: removed.map(entryOf) }),
    ...(figures && { figures }),
    takes,
    clips,
    ...(parts && { parts }),
    ...(typed !== undefined && { typed }),
  };
  return JSON.stringify(file);
}
