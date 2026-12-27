/**
 * The scene a creator acts out: its actors and every take of them, which of
 * the takes are in the scene, and the history of those choices. A take that
 * leaves the scene keeps its entry until it is purged.
 *
 * It knows nothing of tours, AR or pages, so any host can load a scene.
 *
 * @see theater-document.ts.md
 */

import {
  createSlice,
  current,
  type Draft,
  type PayloadAction,
} from "@reduxjs/toolkit";
import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import {
  clipSecond,
  leftSecond,
  pausesIn,
  type ClipTime,
  type Pause,
} from "./theater/clip-time";
import {
  partsIn,
  spokenLinesIn,
  type ScriptPart,
  type SpokenLine,
} from "./theater/play-script";
import { tidyOf, withMark } from "./theater/pause-tidy";
import type { EditedTake, SpeechBlocks } from "./theater/speech-lanes";
import {
  cropOf,
  moveOf,
  type Retimed,
  type SpeechCrop,
  type SpeechMove,
} from "./theater/speech-moves";

/** Where a creator put a figure at one moment of a take, as the difference to
 *  what was recorded. */
export interface Pin {
  /** Seconds of the recording; also before its start or after its end. */
  readonly atS: number;
  /** Metres. */
  readonly shift: readonly [x: number, y: number, z: number];
  /** About the vertical, radians; the recorded way is turned with it. */
  readonly turn: number;
  /** Times the figure's own size. */
  readonly size: number;
  /** Of the head, radians: up, and to its left. */
  readonly nod: number;
  readonly roll: number;
  /** The actor it looks at from here on. */
  readonly lookAt: string | null;
}

/** The first pin of an actor. It puts every take of the actor that has no
 *  pins of its own, also the later ones. */
export interface ActorBase extends Pin {
  /** The take it was set in: there it is one of the pins. */
  readonly takeId: string;
  /** Where the figure stood in the recording at that moment: the takes are
   *  turned about it. */
  readonly around: readonly [x: number, y: number, z: number];
}

/** Leads from the place a take was recorded at to the one where the take it
 *  goes on from stood as that was cut. */
export interface Joint {
  /** Metres. */
  readonly shift: readonly [x: number, y: number, z: number];
  /** About the vertical through `around`, radians. */
  readonly turn: number;
  /** Where the figure stood in the recording as it began, on the ground. */
  readonly around: readonly [x: number, z: number];
}

/** Numbers and switches of one part of an actor. What they mean, and how far
 *  each may go, is known to whoever plays the scene. */
export type Settings = Readonly<Record<string, number | boolean>>;

/** The parts of an actor that have settings, for all of its takes: what is
 *  changed in its voice, and in how it moves. */
const TUNED = ["voice", "movement"] as const;
export type Tuned = (typeof TUNED)[number];

interface TheaterActor {
  readonly actorId: string;
  /** The figure it is drawn as: `builtin:<name>`, or a library's own id. */
  readonly libraryId: string;
  readonly name: string;
  readonly base?: ActorBase;
  readonly voice?: Settings;
  readonly movement?: Settings;
}

const TAKE_STATUSES = ["kept", "dropped", "replaced", "deleted"] as const;
type TakeStatus = (typeof TAKE_STATUSES)[number];

/** A take, which is a recording, with the one clip of it: which part of it
 *  plays, and when. Nobody has decided about it yet. */
export interface NewTake extends ClipTime {
  /** Also the name of the folder that holds its files. */
  readonly takeId: string;
  readonly actorId: string;
  /** How long it is in the scene, seconds. How long its recording is, is
   *  called `recordedS` wherever that is known: not here. */
  readonly lengthS: number;
  /** The name of the clip; that of the take unless given. */
  readonly clipId?: string;
  /** The take it was made again for: keeping this one replaces it. */
  readonly againId: string | null;
  /** Ascending, never empty; the actor's base is not one of them. */
  readonly pins?: readonly Pin[];
  /** The take of the same actor it goes on from: keeping this one ends that
   *  one where this one begins. */
  readonly continuesId?: string;
  /** The second of that one's recording at which it was left. */
  readonly leftAtS?: number;
  /** How it is joined to that one. Stays when that one is purged. */
  readonly joint?: Joint;
  /** It was acted where the actor's base had put the figure, so that the base
   *  does not move it. */
  readonly asActed?: true;
  /** What of the script was spoken in it, and when; never empty. */
  readonly lines?: readonly SpokenLine[];
  /** Before the speech that is said in each of these seconds of the recording
   *  somebody made the pause by hand; ascending, never empty. */
  readonly pulledAtS?: readonly number[];
}

/** A take that waits for its decision. */
export interface WaitingTake extends NewTake {
  /** What it replaces when it is kept, since something was moved: where the
   *  takes lie no longer tells. */
  readonly over?: readonly string[];
}

interface TheaterTake extends NewTake {
  /**
   * `kept`: in the scene. `dropped`: not kept, or asked for from the bin;
   * offered until the next take is kept. `replaced`: a newer take stands in its
   * place. `deleted`: taken out.
   */
  readonly status: TakeStatus;
}

/** A play as the page works with it. Its file has another shape:
 *  `theater/play-file.ts`. */
export interface TheaterScene {
  /** What a person called it, as `cleanName` gives it. */
  readonly name?: string;
  /** It came from a file: the scene that it was made as at first, also when
   *  it went through several files. */
  readonly importedFrom?: string;
  readonly actors: readonly TheaterActor[];
  readonly takes: readonly TheaterTake[];
  /** The script; never empty. */
  readonly parts?: readonly ScriptPart[];
}

/** The base of the step's actor, or the pins of one take. */
type PinChange =
  | {
      readonly takeId: null;
      readonly from: ActorBase | null;
      readonly to: ActorBase | null;
    }
  | {
      readonly takeId: string;
      readonly from: readonly Pin[];
      readonly to: readonly Pin[];
    };

/** Other settings for one part of the step's actor. */
interface Tuning {
  readonly of: Tuned;
  readonly from: Settings | null;
  readonly to: Settings | null;
}

/** A take of the scene gets another length. Its files know the whole one. */
interface Cut {
  readonly takeId: string;
  readonly from: number;
  readonly to: number;
}

/** What gives takes other times. */
type Retiming = "move" | "crop" | "tidy";

/** One change of the scene, to be undone and done again. */
export interface SceneStep {
  readonly kind: "keep" | "delete" | "pin" | "rest" | Retiming | Tuned;
  readonly actorId: string;
  /** Of `keep`: the take that is cut; of `rest`: the one that is whole again. */
  readonly cut?: Cut;
  /** Of `pin`: what was changed. */
  readonly pinned?: PinChange;
  /** Of `voice` and `movement`. */
  readonly tuned?: Tuning;
  /** Of `move`, `crop` and `tidy`: when takes play, in the scene or waiting. */
  readonly times?: readonly Retimed[];
  /** Of the first of them while a take waits: what that one replaces. */
  readonly over?: {
    readonly takeId: string;
    readonly takeIds: readonly string[];
  };
  readonly changes: readonly {
    readonly takeId: string;
    readonly from: TakeStatus;
    readonly to: TakeStatus;
  }[];
}

export interface TheaterDocumentState {
  readonly scene: TheaterScene;
  /** The take that waits for its decision. It is not in `scene`: whoever
   *  stores that has to store this too. */
  readonly draft: WaitingTake | null;
  /** The last step at the end. */
  readonly past: readonly SceneStep[];
  /** The step to do again next at the end. */
  readonly future: readonly SceneStep[];
}

/** A scene without takes, its actors the figures the app draws itself. */
export const NEW_SCENE: TheaterScene = {
  actors: [
    { actorId: "king", libraryId: "builtin:king", name: "King" },
    { actorId: "jester", libraryId: "builtin:jester", name: "Jester" },
    { actorId: "squirrel", libraryId: "builtin:squirrel", name: "Squirrel" },
  ],
  takes: [],
};

/** No scene is so long, seconds. A take that says it begins later or is longer
 *  is none, and a pin further from its take is no pin: a way is walked in small
 *  steps. */
const LONGEST_SCENE_S = 3600;

/** Two pins of a take are further apart: nearer than this it is the same
 *  one, seconds. */
export const SAME_MOMENT_S = 0.05;

/** The shortest take: a figure that only blinks could not be tapped. */
export const SHORTEST_TAKE_S = 0.3;

/** Sums of seconds differ by less, seconds. */
const ROUNDING_S = 1e-6;

// ---- questions about a scene ----

type Span = Pick<NewTake, "actorId" | "startS" | "lengthS">;

const endOf = (take: Span): number => take.startS + take.lengthS;

/** Two takes that only touch do not overlap, also where the sum of an end is
 *  off by the last digit: no take is replaced and no play refused for that. */
const doOverlap = (a: Span, b: Span): boolean =>
  a.actorId === b.actorId &&
  Math.min(endOf(a), endOf(b)) - Math.max(a.startS, b.startS) > ROUNDING_S;

/** The takes in the scene, the one kept last at the end. */
export const keptTakes = ({ takes }: TheaterScene): TheaterTake[] =>
  takes.filter((take) => take.status === "kept");

/** The takes that were dropped, replaced or deleted. */
export const binnedTakes = ({ takes }: TheaterScene): TheaterTake[] =>
  takes.filter((take) => take.status !== "kept");

/** What a take has to say of itself so that one knows what it replaces. */
type Coming = Span &
  Pick<WaitingTake, "againId" | "continuesId" | "leftAtS" | "over">;

/** Whether enough of `take` is before the scene's second `s` to be cut there. */
export const reachesPast = (take: Span, s: number): boolean =>
  s - take.startS >= SHORTEST_TAKE_S - ROUNDING_S;

/** The take of the scene that `take` goes on from. */
const olderOf = (scene: TheaterScene, take: Coming): TheaterTake | undefined =>
  keptTakes(scene).find(
    (o) =>
      o.takeId === take.continuesId &&
      o.actorId === take.actorId &&
      !take.over?.includes(o.takeId) &&
      reachesPast(o, take.startS),
  );

type Later = Pick<
  NewTake,
  "takeId" | "actorId" | "startS" | "continuesId" | "leftAtS"
>;

/** The take that `take` names as the one it goes on from. One that does not
 *  say where it left it began after it. */
const namedBefore = (
  { takes }: TheaterScene,
  take: Later,
): TheaterTake | undefined =>
  takes.find(
    (o) =>
      o.takeId === take.continuesId &&
      o.actorId === take.actorId &&
      (take.leftAtS !== undefined || o.startS < take.startS),
  );

/** The take that `take` was acted to go on from, in the scene or in the bin:
 *  its recording still says where, also when either was moved since. None for
 *  one that a file has go on from itself through others, so whoever asks for
 *  one after the other comes to an end. */
export function actedAfter(
  scene: TheaterScene,
  take: Later,
): TheaterTake | undefined {
  const older = namedBefore(scene, take);
  const seen = new Set<string>();
  let one = older;
  while (one !== undefined && !seen.has(one.takeId)) {
    if (one.takeId === take.takeId) return undefined;
    seen.add(one.takeId);
    one = namedBefore(scene, one);
  }
  return older;
}

/** `take` with the second at which it left the one it goes on from. From then
 *  on that stays, whatever is done to the time of either. */
function withLeft<T extends NewTake>(scene: TheaterScene, take: T): T {
  const older = actedAfter(scene, take);
  if (older === undefined || take.leftAtS !== undefined) return take;
  return { ...take, leftAtS: leftSecond(older, take) };
}

/** The takes that keeping `take` replaces: the same actor's that it overlaps
 *  (nobody meets themselves), and the one it was made again for. One that goes
 *  on from another replaces all that came after that one, unless it is only
 *  another try. */
export function takesReplacedBy(
  scene: TheaterScene,
  take: Coming,
): TheaterTake[] {
  const older = olderOf(scene, take);
  const isNamed = ({ takeId }: TheaterTake): boolean =>
    takeId === take.againId || take.over?.includes(takeId) === true;
  if (older === undefined) {
    return keptTakes(scene).filter((o) => isNamed(o) || doOverlap(o, take));
  }
  const { actorId, startS } = older;
  const lengthS = take.againId === null ? Infinity : endOf(take) - startS;
  return keptTakes(scene).filter(
    (o) =>
      o !== older && (isNamed(o) || doOverlap(o, { actorId, startS, lengthS })),
  );
}

/** How keeping `take` cuts the one it goes on from; `null` when it does not.
 *  One that was cut earlier in the meantime comes back up to here. */
export function cutBy(scene: TheaterScene, take: Coming): Cut | null {
  const older = olderOf(scene, take);
  if (older === undefined) return null;
  const { takeId, startS, lengthS: from } = older;
  const isThere = (lengthS: number): boolean => startS + lengthS <= take.startS;
  // A rest that is shorter now would let it say more than it had said there.
  const leftS = clipSecond(older, leftSecond(older, take));
  const isLeftSooner = leftS < take.startS - startS - ROUNDING_S;
  const wholeS = isLeftSooner
    ? Math.max(leftS, SHORTEST_TAKE_S)
    : take.startS - startS;
  if (isThere(from) && Math.abs(wholeS - from) < ROUNDING_S) return null;
  let to = wholeS;
  // The sum is rounded, and may lie behind the start.
  for (let less = 1e-9; !isThere(to); less *= 2) to = wholeS - less;
  return { takeId, from, to };
}

/** The takes that are seen and heard now, each with how much of it: while one
 *  waits, as if it were kept. What `lanesOf` and the moves of a speech ask
 *  for. */
export function takesToEdit({
  scene,
  draft,
}: Pick<TheaterDocumentState, "scene" | "draft">): EditedTake[] {
  const kept = keptTakes(scene);
  if (draft === null) {
    return kept.map((take) => ({ ...take, shownS: take.lengthS }));
  }
  const replaced = takesReplacedBy(scene, draft);
  const cut = cutBy(scene, draft);
  const cutsId = olderOf(scene, draft)?.takeId ?? null;
  const shownOf = (take: TheaterTake): number => {
    if (replaced.includes(take)) return 0;
    const toS = take.takeId === cut?.takeId ? cut.to : Infinity;
    return Math.min(take.lengthS, toS);
  };
  return [
    ...kept.map((take) => ({ ...take, shownS: shownOf(take) })),
    { ...draft, shownS: draft.lengthS, waits: { cutsId } },
  ];
}

/** The take to bring back next, of `actorId` or of anyone. */
export const lastDropped = (
  { takes }: TheaterScene,
  actorId?: string,
): TheaterTake | undefined =>
  takes
    .filter((take) => take.status === "dropped")
    .filter((take) => actorId === undefined || take.actorId === actorId)
    .at(-1);

/** The takes that `step` changed. */
const takesIn = ({ changes, pinned, cut }: SceneStep): string[] => [
  ...changes.map((change) => change.takeId),
  ...(pinned?.takeId ? [pinned.takeId] : []),
  ...(cut ? [cut.takeId] : []),
];

/** The takes in the bin that no undo and no redo leads back to: nothing else
 *  would, once the page that made the history is gone. */
export function binToOffer({
  scene,
  past,
  future,
}: Pick<TheaterDocumentState, "scene" | "past" | "future">): TheaterTake[] {
  const named = new Set([...past, ...future].flatMap(takesIn));
  return binnedTakes(scene).filter((take) => !named.has(take.takeId));
}

/** The first moment from `t` on at which the actor is not in the scene. */
export function freeFrom(
  scene: TheaterScene,
  actorId: string,
  t: number,
): number {
  const own = keptTakes(scene)
    .filter((take) => take.actorId === actorId)
    .sort((a, b) => a.startS - b.startS);
  let free = t;
  for (const take of own) {
    if (take.startS <= free && free < endOf(take)) free = endOf(take);
  }
  return free;
}

export const hasActor = ({ actors }: TheaterScene, actorId: string): boolean =>
  actors.some((actor) => actor.actorId === actorId);

// ---- a scene from outside ----

/** A take's id names a folder. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Whether `v` can name a take, a clip, an actor or a play. */
export const isPlainId = (v: unknown): v is string =>
  typeof v === "string" && ID.test(v);
const isId = isPlainId;

const isAboveZero = (v: unknown): v is number => isFiniteNumber(v) && v > 0;
const isStart = (v: unknown): v is number =>
  isFiniteNumber(v) && v >= 0 && v <= LONGEST_SCENE_S;
const isLength = (v: unknown): v is number =>
  isAboveZero(v) && v <= LONGEST_SCENE_S;

/** So many pauses of one take can be known as made by hand: more than anybody
 *  pulls, and few enough to be looked through at once. */
const MOST_PULLED = 1000;

/** A second of a recording; also before it or behind it. */
const isMoment = (v: unknown): v is number =>
  isFiniteNumber(v) && Math.abs(v) <= LONGEST_SCENE_S;

const isTriple = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every(isFiniteNumber);

/** The pin in `value`, or `null`: it is none. */
function pinIn(value: unknown): Pin | null {
  if (!isJsonObject(value)) return null;
  const { atS, shift, turn, size, nod, roll, lookAt = null } = value;
  const areNumbers =
    isMoment(atS) &&
    isFiniteNumber(turn) &&
    isFiniteNumber(nod) &&
    isFiniteNumber(roll);
  const isWhole = areNumbers && isTriple(shift) && isAboveZero(size);
  if (!isWhole || (lookAt !== null && !isId(lookAt))) return null;
  return { atS, shift, turn, size, nod, roll, lookAt };
}

function baseIn(value: unknown): ActorBase | null {
  const pin = pinIn(value);
  if (pin === null || !isJsonObject(value)) return null;
  const { takeId, around } = value;
  return isId(takeId) && isTriple(around) ? { ...pin, takeId, around } : null;
}

/** The joint in `value`, or `null`: it is none. */
function jointIn(value: unknown): Joint | null {
  if (!isJsonObject(value)) return null;
  const { shift, turn, around } = value;
  return isTriple(shift) && isFiniteNumber(turn) && isPair(around)
    ? { shift, turn, around }
    : null;
}

/** The settings in `value`, `null` without any; `leftOut` hears the name of
 *  each that is neither a number nor a switch. */
function settingsIn(
  value: unknown,
  leftOut: (name: string) => void = () => undefined,
): Settings | null {
  if (value === undefined || value === null) return null;
  if (!isJsonObject(value)) {
    leftOut("");
    return null;
  }
  const usable = Object.entries(value).filter(
    (entry): entry is [string, number | boolean] => {
      const isOne = isFiniteNumber(entry[1]) || typeof entry[1] === "boolean";
      if (!isOne) leftOut(`.${entry[0]}`);
      return isOne;
    },
  );
  return usable.length === 0 ? null : Object.fromEntries(usable);
}

const isSameSettings = (a: Settings | null, b: Settings | null): boolean => {
  if (a === null || b === null) return a === b;
  const names = Object.keys(a);
  return (
    names.length === Object.keys(b).length &&
    names.every((name) => a[name] === b[name])
  );
};

/** What a take may say of another one it goes on from, and of its base. */
type Links = Pick<NewTake, "continuesId" | "leftAtS" | "joint" | "asActed">;
const LINKS = ["continuesId", "leftAtS", "joint", "asActed"] as const;

/** Those of `value` that are usable; `leftOut` hears of the others. */
export function linksIn(
  value: Readonly<Partial<Record<keyof Links, unknown>>>,
  takeId: string,
  leftOut: (name: keyof Links) => void = () => undefined,
): Links {
  const { continuesId, leftAtS, asActed } = value;
  const joint = jointIn(value.joint);
  const links: Links = {
    ...(isId(continuesId) &&
      continuesId !== takeId && {
        continuesId,
        ...(isMoment(leftAtS) && { leftAtS }),
      }),
    ...(joint && { joint }),
    ...(asActed === true && { asActed }),
  };
  for (const name of LINKS) {
    if ((value[name] ?? null) !== null && !(name in links)) leftOut(name);
  }
  return links;
}

const isSameMoment = (a: Pick<Pin, "atS">, b: Pick<Pin, "atS">): boolean =>
  Math.abs(a.atS - b.atS) < SAME_MOMENT_S;

/** `pins` with `pin`, in place of one at the same moment. */
const withPin = (pins: readonly Pin[], pin: Pin): Pin[] =>
  [...pins.filter((o) => !isSameMoment(o, pin)), pin].sort(
    (a, b) => a.atS - b.atS,
  );

const hasPinAt = (
  { pins = [] }: Pick<NewTake, "pins">,
  moment: Pick<Pin, "atS">,
): boolean => pins.some((pin) => isSameMoment(pin, moment));

/** The most letters a name keeps, and how much of a text is looked at. */
const LONGEST_NAME = 40;
const LOOKED_AT = 1000;
/** Turns the letters after it around, cannot be seen, or is half a letter. */
const UNSEEN = /[\p{Bidi_Control}\p{Cs}\u200B\u2060]/gu;

/** `text` as a name that can stand in one line; `null` when nothing is left. */
export function cleanName(text: string): string | null {
  const line = text
    .slice(0, LOOKED_AT)
    .replace(/[\s\p{Cc}]+/gu, " ")
    .replace(UNSEEN, "")
    .replace(/ +/g, " ")
    .normalize("NFC")
    .trim();
  return [...line].slice(0, LONGEST_NAME).join("").trim() || null;
}

/** What a scene says of itself; `leftOut` hears of what is not usable. */
function headIn(
  { name = null, importedFrom = null }: Readonly<Record<string, unknown>>,
  leftOut: (where: string) => void,
): Pick<TheaterScene, "name" | "importedFrom"> {
  const clean = typeof name === "string" ? cleanName(name) : null;
  if (name !== null && clean === null) leftOut("name of the scene");
  const isOrigin = isId(importedFrom);
  if (importedFrom !== null && !isOrigin) leftOut("importedFrom of the scene");
  return {
    ...(clean !== null && { name: clean }),
    ...(isOrigin && { importedFrom }),
  };
}

/** Hears of a value that is left out, and where it was; `what` is said of
 *  words that somebody wrote or spoke. */
type LeftOut = (where: string, what?: "words") => void;

/**
 * The scene in a parsed value. Throws an `Error` that says where it is
 * wrong. A `libraryId` nobody knows is not wrong: the host shows a
 * placeholder. Neither is a broken pin or base, or whatever else a take may
 * lack, which would hide every take: it is left out, and `leftOut` hears of
 * it.
 */
export function parseTheaterScene(
  value: unknown,
  leftOut: LeftOut = () => undefined,
): TheaterScene {
  if (!isJsonObject(value)) throw new Error("scene: not an object");
  const { actors, takes } = value;
  if (!Array.isArray(actors)) throw new Error("scene: actors is not a list");
  if (!Array.isArray(takes)) throw new Error("scene: takes is not a list");
  const known = actors.map((actor, i) => parseActor(actor, i, leftOut));
  const bases = known.flatMap(({ base }) => (base ? [base] : []));
  const isActor = (actorId: string): boolean =>
    known.some((actor) => actor.actorId === actorId);
  const parts = partsIn(value["parts"], isActor, leftOut);
  const scene: TheaterScene = {
    ...headIn(value, leftOut),
    actors: known,
    takes: takes.map((take, i) =>
      besideBases(parseTake(take, i, leftOut), bases, leftOut),
    ),
    ...(parts && { parts }),
  };
  refuseTwins(
    "actorId",
    scene.actors.map((actor) => actor.actorId),
  );
  refuseTwins(
    "takeId",
    scene.takes.map((take) => take.takeId),
  );
  for (const { takeId, actorId } of scene.takes) {
    if (!hasActor(scene, actorId)) {
      throw new Error(`scene: take ${takeId} has no actor`);
    }
  }
  const kept = keptTakes(scene);
  for (const take of kept) {
    const other = kept.find((o) => o !== take && doOverlap(o, take));
    if (other === undefined) continue;
    throw new Error(
      `scene: takes ${take.takeId} and ${other.takeId} of one actor overlap`,
    );
  }
  return scene;
}

function parseActor(value: unknown, i: number, leftOut: LeftOut): TheaterActor {
  const at = `scene: actor ${i + 1}`;
  if (!isJsonObject(value)) throw new Error(`${at} is not an object`);
  const { actorId, libraryId, name } = value;
  if (!isId(actorId)) throw new Error(`${at} has no usable actorId`);
  if (typeof libraryId !== "string" || libraryId === "") {
    throw new Error(`${at} has no libraryId`);
  }
  if (typeof name !== "string") throw new Error(`${at} has no name`);
  const { base = null } = value;
  const whole = base === null ? null : baseIn(base);
  if (base !== null && whole === null) leftOut(`base of actor ${actorId}`);
  const tuned = TUNED.flatMap((of) => {
    const settings = settingsIn(value[of], (part) =>
      leftOut(`${of}${part} of actor ${actorId}`),
    );
    return settings === null ? [] : [[of, settings] as const];
  });
  return {
    ...{ actorId, libraryId, name },
    ...(whole && { base: whole }),
    ...Object.fromEntries(tuned),
  };
}

function parseTake(value: unknown, i: number, leftOut: LeftOut): TheaterTake {
  const at = `scene: take ${i + 1}`;
  if (!isJsonObject(value)) throw new Error(`${at} is not an object`);
  const { takeId, actorId, startS, lengthS, againId = null } = value;
  if (!isId(takeId)) throw new Error(`${at} has no usable takeId`);
  if (!isId(actorId)) throw new Error(`${at} has no usable actorId`);
  if (!isStart(startS)) throw new Error(`${at} has no usable startS`);
  if (!isLength(lengthS)) throw new Error(`${at} has no usable lengthS`);
  if (againId !== null && !isId(againId)) {
    throw new Error(`${at} has no usable againId`);
  }
  const status = TAKE_STATUSES.find((s) => s === value["status"]);
  if (status === undefined) throw new Error(`${at} has an unknown status`);
  const links = linksIn(value, takeId, (name) =>
    leftOut(`${name} of take ${takeId}`),
  );
  const pins = parsePins(value["pins"] ?? [], takeId, leftOut);
  const lines = spokenLinesIn(value["lines"], takeId, leftOut);
  const { pulledAtS = [] } = value;
  const isMarks =
    Array.isArray(pulledAtS) &&
    pulledAtS.length <= MOST_PULLED &&
    pulledAtS.every(
      (s, k) => isMoment(s) && (k === 0 || s >= pulledAtS[k - 1]),
    );
  if (!isMarks) leftOut(`pulledAtS of take ${takeId}`);
  return {
    ...{ takeId, actorId, startS, lengthS, againId },
    ...clipIn(value, at),
    ...links,
    ...(pins.length > 0 && { pins }),
    ...(lines.length > 0 && { lines }),
    ...(isMarks && pulledAtS.length > 0 && { pulledAtS }),
    status,
  };
}

/** Which part of a take plays. Throws when that is broken: it would play
 *  something else, and at another time. */
function clipIn(
  { fromS = 0, pauses = [], clipId }: Readonly<Record<string, unknown>>,
  at: string,
): Pick<NewTake, "fromS" | "pauses" | "clipId"> {
  if (!isStart(fromS)) throw new Error(`${at} has no usable fromS`);
  const rests = pausesIn(pauses);
  if (rests === null) throw new Error(`${at} has no usable pauses`);
  if (clipId !== undefined && !isId(clipId)) {
    throw new Error(`${at} has no usable clipId`);
  }
  return {
    ...(clipId !== undefined && { clipId }),
    ...(fromS > 0 && { fromS }),
    ...(rests.length > 0 && { pauses: rests }),
  };
}

/** `take` without a pin at the moment of a base that was set in it: the base
 *  is the one that was set last. */
function besideBases(
  { pins = [], ...take }: TheaterTake,
  bases: readonly ActorBase[],
  leftOut: LeftOut,
): TheaterTake {
  const own = bases.filter((base) => base.takeId === take.takeId);
  const left = pins.filter((pin) => !own.some((o) => isSameMoment(o, pin)));
  if (left.length < pins.length) {
    leftOut(`pin at the base of take ${take.takeId}`);
  }
  return left.length === 0 ? take : { ...take, pins: left };
}

function parsePins(value: unknown, takeId: string, leftOut: LeftOut): Pin[] {
  if (!Array.isArray(value)) {
    leftOut(`pins of take ${takeId}`);
    return [];
  }
  return value.reduce<Pin[]>((pins, one: unknown, i) => {
    const pin = pinIn(one);
    if (pin !== null && !pins.some((o) => isSameMoment(o, pin))) {
      return withPin(pins, pin);
    }
    leftOut(`pin ${i + 1} of take ${takeId}`);
    return pins;
  }, []);
}

function refuseTwins(name: string, ids: readonly string[]): void {
  const twin = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twin !== undefined) throw new Error(`scene: ${name} ${twin} twice`);
}

// ---- the changes ----

type Doc = Draft<TheaterDocumentState>;

const takeOf = (s: Doc, takeId: string): Draft<TheaterTake> | undefined =>
  s.scene.takes.find((take) => take.takeId === takeId);

const actorOf = (s: Doc, actorId: string): Draft<TheaterActor> | undefined =>
  s.scene.actors.find((actor) => actor.actorId === actorId);

function tune(
  s: Doc,
  actorId: string,
  of: Tuned,
  settings: Settings | null,
): void {
  const actor = actorOf(s, actorId)!;
  if (settings === null) delete actor[of];
  else actor[of] = settings;
}

function setTimes(
  take: Draft<NewTake>,
  { startS, lengthS, pauses, pulledAtS }: Retimed["to"],
): void {
  Object.assign(take, { startS, lengthS });
  if (pauses === undefined) delete take.pauses;
  else take.pauses = pauses as Draft<Pause[]>;
  if (pulledAtS === undefined) delete take.pulledAtS;
  else take.pulledAtS = [...pulledAtS];
}

function setSide(
  s: Doc,
  { actorId, changes, pinned, tuned, cut, times = [], over }: SceneStep,
  side: "from" | "to",
): void {
  if (cut !== undefined) takeOf(s, cut.takeId)!.lengthS = cut[side];
  for (const one of times) {
    // It may wait, or have been decided about since.
    const isDraft = s.draft?.takeId === one.takeId;
    setTimes(isDraft ? s.draft! : takeOf(s, one.takeId)!, one[side]);
  }
  if (over && s.draft?.takeId === over.takeId) {
    if (side === "to") s.draft.over = [...over.takeIds];
    else delete s.draft.over;
  }
  for (const change of changes) {
    takeOf(s, change.takeId)!.status = change[side];
  }
  if (tuned !== undefined) tune(s, actorId, tuned.of, tuned[side]);
  if (pinned === undefined) return;
  if (pinned.takeId === null) {
    const actor = actorOf(s, actorId)!;
    const base = pinned[side];
    if (base === null) delete actor.base;
    else actor.base = base as Draft<ActorBase>;
    return;
  }
  const take = takeOf(s, pinned.takeId)!;
  const pins = pinned[side];
  if (pins.length === 0) delete take.pins;
  else take.pins = pins as Draft<Pin[]>;
}

const pinStep = (actorId: string, pinned: PinChange): Draft<SceneStep> =>
  ({ kind: "pin", actorId, changes: [], pinned }) as Draft<SceneStep>;

const baseOf = (s: Doc, actorId: string): ActorBase | null =>
  actorOf(s, actorId)?.base ?? null;

/** `replaced` leave the scene for another take of their actor. */
const leaving = (
  replaced: readonly NewTake[],
): Draft<SceneStep["changes"][number]>[] =>
  replaced.map(({ takeId }) => ({ takeId, from: "kept", to: "replaced" }));

/** Does `step` for the first time; what was undone before is gone. */
function doStep(s: Doc, step: Draft<SceneStep>): void {
  setSide(s, step, "to");
  s.past.push(step);
  s.future = [];
}

/** Other times for some takes as one step, which is about `speech`. */
function retime(
  s: Doc,
  kind: Retiming,
  speech: SpeechMove["speech"],
  times: readonly Retimed[],
): void {
  if (times.length === 0) return;
  const { scene, draft } = s;
  const { actorId } =
    draft?.takeId === speech.takeId ? draft : takeOf(s, speech.takeId)!;
  const over = draft &&
    !draft.over && {
      takeId: draft.takeId,
      takeIds: takesReplacedBy(scene, draft).map(({ takeId }) => takeId),
    };
  const step: SceneStep = {
    ...{ kind, actorId, changes: [], times },
    ...(over && { over }),
  };
  doStep(s, step as Draft<SceneStep>);
}

/** The take that waits as one in the bin. */
const binned = ({
  over: _over,
  ...take
}: Draft<WaitingTake>): Draft<TheaterTake> => ({ ...take, status: "dropped" });

/** Whether `take` may wait for its decision: none waits yet, its actor is
 *  there, its id is new and names a folder, and a scene file that holds it
 *  can be read back. `take` may come from a file that a crash left behind. */
export const isRecordable = (
  { scene, draft }: Pick<TheaterDocumentState, "scene" | "draft">,
  take: NewTake,
): boolean =>
  draft === null &&
  isId(take.takeId) &&
  !scene.takes.some((o) => o.takeId === take.takeId) &&
  hasActor(scene, take.actorId) &&
  isStart(take.startS) &&
  isLength(take.lengthS) &&
  (take.againId === null || isId(take.againId));

const initialState: TheaterDocumentState = {
  scene: NEW_SCENE,
  draft: null,
  past: [],
  future: [],
};

/** A change that is not possible leaves the state as it is, the same object,
 *  so that a caller can tell. */
const theaterDocumentSlice = createSlice({
  name: "theaterDocument",
  initialState,
  reducers: {
    /** Another scene; `scene` has been through `parseTheaterScene`. Not while
     *  a take waits: nothing but this state names it. */
    sceneOpened: (s, { payload }: PayloadAction<TheaterScene>) =>
      s.draft === null ? { ...initialState, scene: payload } : undefined,
    /** The scene is gone from the disk, the take that waits with it. */
    sceneDeleted: () => initialState,
    /** The scene is closed with all of it on the disk, the take that waits
     *  too: it is there again when the scene is opened. */
    sceneLeft: () => initialState,
    /** Another name, or none when nothing of it is left. No step: an undo is
     *  about the takes. */
    sceneNamed(s, { payload }: PayloadAction<string>) {
      const name = cleanName(payload);
      if (name === null) delete s.scene.name;
      else s.scene.name = name;
    },
    /** A take ended, or one that waited before was found, with all that was
     *  done to it. It never takes the place of another that waits. A take it
     *  was made for or goes on from is forgotten when the scene does not know
     *  it. */
    takeRecorded(s, { payload }: PayloadAction<WaitingTake>) {
      if (!isRecordable(s, payload)) return;
      const { continuesId, leftAtS, joint, asActed, ...take } = payload;
      const { againId, actorId } = take;
      const isKnown = s.scene.takes.some((t) => t.takeId === againId);
      const isOlder = s.scene.takes.some(
        (t) => t.takeId === continuesId && t.actorId === actorId,
      );
      const links = isOlder
        ? { continuesId, leftAtS, joint, asActed }
        : { joint, asActed };
      const draft = {
        ...take,
        againId: isKnown ? againId : null,
        ...linksIn(links, take.takeId),
      };
      s.draft = withLeft(s.scene, draft) as Draft<NewTake>;
    },
    /** Named by its id, so that a late answer keeps no other take. `asActed`
     *  as the take has it, but one that goes on from another is put where
     *  that one is. */
    takeKept(
      s,
      {
        payload,
      }: PayloadAction<Pick<NewTake, "takeId"> & { asActed?: boolean }>,
    ) {
      if (s.draft?.takeId !== payload.takeId) return;
      const { asActed: _before, over: _over, ...draft } = s.draft;
      const { takeId, actorId } = draft;
      const older = olderOf(s.scene, s.draft);
      const replaced = takesReplacedBy(s.scene, s.draft);
      const cut = cutBy(s.scene, s.draft);
      const isAsActed = older ? older.asActed : payload.asActed;
      for (const take of s.scene.takes) {
        if (take.status === "dropped") take.status = "deleted";
      }
      s.scene.takes.push({
        ...draft,
        ...(isAsActed && { asActed: true }),
        status: "deleted",
      });
      s.draft = null;
      doStep(s, {
        kind: "keep",
        actorId,
        changes: [
          { takeId, from: "deleted", to: "kept" },
          ...leaving(replaced),
        ],
        ...(cut && { cut }),
      });
    },
    /** A take of the scene goes on again up to the end of its recording, which
     *  is `recordedS` long. It replaces what stands in its way. */
    restBrought(
      s,
      {
        payload: { takeId, recordedS },
      }: PayloadAction<
        Pick<NewTake, "takeId"> & { readonly recordedS: number }
      >,
    ) {
      const take = takeOf(s, takeId);
      if (take?.status !== "kept") return;
      const { actorId, startS, lengthS: from } = take;
      const lengthS = clipSecond(take, recordedS);
      if (!isLength(lengthS) || lengthS <= from) return;
      const whole = { actorId, startS, lengthS };
      const inWay = keptTakes(s.scene).filter(
        (o) => o.takeId !== takeId && doOverlap(o, whole),
      );
      doStep(s, {
        kind: "rest",
        actorId,
        changes: leaving(inWay),
        cut: { takeId, from, to: lengthS },
      });
    },
    takeDropped(s) {
      if (s.draft === null) return;
      s.scene.takes.push(binned(s.draft));
      s.draft = null;
    },
    /** The take dropped last waits again. One that waited goes to the far end
     *  of the row, so that asking again comes back to it. */
    takeBroughtBack(s) {
      const back = lastDropped(s.scene);
      if (back === undefined) return;
      s.scene.takes = s.scene.takes.filter((t) => t.takeId !== back.takeId);
      if (s.draft) s.scene.takes.unshift(binned(s.draft));
      const { status: _status, ...draft } = back;
      s.draft = draft as Draft<NewTake>;
    },
    /** Every take of `binToOffer` counts as dropped, so that
     *  `takeBroughtBack` leads through all of them. */
    binOffered(s) {
      for (const { takeId } of binToOffer(s)) {
        takeOf(s, takeId)!.status = "dropped";
      }
    },
    takeDeleted(s, { payload }: PayloadAction<{ takeId: string }>) {
      const take = takeOf(s, payload.takeId);
      if (take?.status !== "kept") return;
      const { takeId, actorId } = take;
      doStep(s, {
        kind: "delete",
        actorId,
        changes: [{ takeId, from: "kept", to: "deleted" }],
      });
    },
    /** Pins the figure at a moment of a take that is in the scene, in place of
     *  a pin at the same moment. An actor without a base gets it with the next
     *  pin that is set anew; `around` is where the figure was recorded at that moment. */
    pinSet(
      s,
      {
        payload: { takeId, pin, around },
      }: PayloadAction<
        Pick<ActorBase, "takeId" | "around"> & { readonly pin: Pin }
      >,
    ) {
      const take = takeOf(s, takeId);
      const clean = pinIn(pin);
      if (take?.status !== "kept" || clean === null) return;
      const { actorId, pins: from = [] } = take;
      const base = baseOf(s, actorId);
      const isAtBase = base?.takeId === takeId && isSameMoment(base, clean);
      const isNewBase = base === null && !hasPinAt(take, clean);
      if (!isAtBase && !isNewBase) {
        const to = withPin(from, clean);
        doStep(s, pinStep(actorId, { takeId, from: [...from], to }));
        return;
      }
      // It keeps its moment: a pin of the take may be close to it.
      const { atS } = base ?? clean;
      const to = baseIn({ ...clean, atS, takeId, around });
      if (to === null) return;
      doStep(s, pinStep(actorId, { takeId: null, from: base, to }));
    },
    /** The pin of a take at that moment; also the base, where it was set. */
    pinRemoved(
      s,
      {
        payload: { takeId, atS },
      }: PayloadAction<Pick<ActorBase, "takeId" | "atS">>,
    ) {
      const isIt = (pin: Pin): boolean => isSameMoment(pin, { atS });
      // Its take may be gone: it still moves the others.
      for (const { actorId, base } of s.scene.actors) {
        if (base?.takeId !== takeId || !isIt(base)) continue;
        doStep(s, pinStep(actorId, { takeId: null, from: base, to: null }));
        return;
      }
      const take = takeOf(s, takeId);
      if (take?.status !== "kept") return;
      const { actorId, pins: from = [] } = take;
      const to = from.filter((pin) => !isIt(pin));
      if (to.length === from.length) return;
      doStep(s, pinStep(actorId, { takeId, from: [...from], to }));
    },
    /** Another base for an actor, or none: its take may be gone. Not where that
     *  take has a pin of its own. */
    baseSet(
      s,
      {
        payload: { actorId, base },
      }: PayloadAction<{
        readonly actorId: string;
        readonly base: ActorBase | null;
      }>,
    ) {
      const from = baseOf(s, actorId);
      const to = base === null ? null : baseIn(base);
      const isChange = to !== null || (base === null && from !== null);
      if (!isChange || !hasActor(s.scene, actorId)) return;
      const take = to && takeOf(s, to.takeId);
      if (take && hasPinAt(take, to)) return;
      doStep(s, pinStep(actorId, { takeId: null, from, to }));
    },
    /** Other settings for one part of an actor, or none: as it was acted. */
    settingsSet(
      s,
      {
        payload: { actorId, of, settings },
      }: PayloadAction<{
        readonly actorId: string;
        readonly of: Tuned;
        readonly settings: Settings | null;
      }>,
    ) {
      const actor = actorOf(s, actorId);
      const from = actor?.[of] ?? null;
      const to = settingsIn(settings);
      if (actor === undefined || isSameSettings(from, to)) return;
      const tuned = { of, from: from && { ...from }, to };
      doStep(s, { kind: of, actorId, changes: [], tuned });
    },
    /** The last step that set this part of an actor never was, whatever was
     *  done to anything else since: it could not be carried out. */
    settingsWithdrawn(
      s,
      {
        payload: { actorId, of },
      }: PayloadAction<{ readonly actorId: string; readonly of: Tuned }>,
    ) {
      const isIt = (step: SceneStep): boolean =>
        step.actorId === actorId && step.tuned?.of === of;
      const failed = s.past.filter(isIt).at(-1);
      if (failed?.tuned === undefined) return;
      const { from } = failed.tuned;
      tune(s, actorId, of, from);
      s.past.splice(s.past.indexOf(failed), 1);
      // The one that came after it, when that is undone, begins there too.
      const next = s.future.filter(isIt).at(-1);
      if (next?.tuned) next.tuned.from = from;
    },
    /** Moves a speech with all that begins together with it or later, as far
     *  as that goes; what is not kept and does not wait stays. `blocks` is what
     *  is said in the takes. A gesture is shown by reducing it, and one step
     *  when the finger lets go. */
    speechMoved(
      s,
      { payload }: PayloadAction<SpeechMove & { blocks: SpeechBlocks }>,
    ) {
      const { blocks, speech } = payload;
      const takes = takesToEdit(current(s));
      const { times } = moveOf(takes, blocks, payload);
      retime(s, "move", speech, withMark(takes, blocks, speech, times));
    },
    /** Makes every pause short that is too long and that nobody made by hand,
     *  in all lanes as one step. Not while a take waits: it may go again. */
    pausesTidied(
      s,
      { payload: { blocks } }: PayloadAction<{ blocks: SpeechBlocks }>,
    ) {
      if (s.draft !== null) return;
      const { pauses, times } = tidyOf(takesToEdit(current(s)), blocks);
      if (pauses[0]) retime(s, "tidy", pauses[0].speech, times);
    },
    /** Takes something off one end of a speech, or puts it back: nothing else
     *  moves, and the recording keeps it. */
    speechCropped(
      s,
      { payload }: PayloadAction<SpeechCrop & { blocks: SpeechBlocks }>,
    ) {
      const { blocks, speech } = payload;
      const { times } = cropOf(takesToEdit(current(s)), blocks, payload);
      retime(s, "crop", speech, times);
    },
    undone(s) {
      const step = s.past.pop();
      if (step === undefined) return;
      setSide(s, step, "from");
      s.future.push(step);
    },
    redone(s) {
      const step = s.future.pop();
      if (step === undefined) return;
      setSide(s, step, "to");
      s.past.push(step);
    },
    /** For good: the caller has deleted the files. A take in the scene and
     *  the waiting one stay. */
    takesPurged(s, { payload }: PayloadAction<{ takeIds: readonly string[] }>) {
      const isGone = (takeId: string | null): boolean =>
        s.scene.takes.some(
          (t) =>
            t.takeId === takeId &&
            t.status !== "kept" &&
            payload.takeIds.includes(takeId),
        );
      const gone = new Set(payload.takeIds.filter(isGone));
      if (gone.size === 0) return;
      s.scene.takes = s.scene.takes.filter((t) => !gone.has(t.takeId));
      for (const take of [...s.scene.takes, s.draft]) {
        if (take?.againId && gone.has(take.againId)) take.againId = null;
        if (take?.continuesId && gone.has(take.continuesId)) {
          delete take.continuesId;
          delete take.leftAtS;
        }
      }
      // An undo still brings back what the step did to the other takes.
      for (const step of s.past) {
        step.changes = step.changes.filter((c) => !gone.has(c.takeId));
        if (step.cut && gone.has(step.cut.takeId)) delete step.cut;
      }
      for (const step of [...s.past, ...s.future]) {
        if (!step.times) continue;
        step.times = step.times.filter((one) => !gone.has(one.takeId));
      }
      s.past = s.past.filter(
        ({ changes, pinned, tuned, cut, times = [] }) =>
          changes.length > 0 ||
          times.length > 0 ||
          cut ||
          tuned ||
          (pinned && !gone.has(pinned.takeId ?? "")),
      );
      // A redo would take out what a purged take had replaced and put nothing
      // in its place, and the steps after it build on it.
      const broken = s.future.map((step) =>
        takesIn(step).some((takeId) => gone.has(takeId)),
      );
      s.future = s.future
        .slice(broken.lastIndexOf(true) + 1)
        .filter((step) => step.times?.length !== 0);
    },
  },
});

export const theaterDocumentActions = theaterDocumentSlice.actions;
export const theaterDocumentReducer = theaterDocumentSlice.reducer;
