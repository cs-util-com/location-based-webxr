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
  createNextState,
  createSlice,
  current,
  type Draft,
  type PayloadAction,
} from "@reduxjs/toolkit";
import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import { freeName } from "./theater/actor-names";
import {
  clipSecond,
  leftSecond,
  pausesIn,
  type ClipTime,
  type Pause,
} from "./theater/clip-time";
import {
  figureIn,
  figureNamed,
  isOwnId,
  libraryIdOf,
  MOST_FIGURES,
  type FigureChange,
  type OwnFigure,
} from "./theater/own-figure";
import {
  MOST_TYPED,
  partsIn,
  tooMuchIn,
  spokenLinesIn,
  type ScriptPart,
  type SpokenLine,
} from "./theater/play-script";
import { tidyOf, withMark } from "./theater/pause-tidy";
import { renamedIn } from "./theater/script-text";
import { timesBeside } from "./theater/script-times";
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
  /** The figure it is drawn as: `builtin:<name>`, or `own:<figureId>` for one
   *  of the play's own. */
  readonly libraryId: string;
  readonly name: string;
  readonly base?: ActorBase;
  readonly voice?: Settings;
  readonly movement?: Settings;
}

/** An actor that was taken out of the play. */
interface RemovedActor extends TheaterActor {
  /** Where among the actors it comes back. Whoever is there only for a take
   *  that waits is not counted. */
  readonly place: number;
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
  /** Its figure was led like a puppet: beside the movement of the phone it has
   *  files with the way of the figure. */
  readonly isLed?: true;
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
  /** Those that an undo or a take in the bin may bring back; never empty. */
  readonly removed?: readonly RemovedActor[];
  /** The play's own; never empty. Also those that only an undo or a removed
   *  actor still names: `castInUse` leaves the others out. */
  readonly figures?: readonly OwnFigure[];
  readonly takes: readonly TheaterTake[];
  /** The script; never empty. */
  readonly parts?: readonly ScriptPart[];
  /** What somebody typed as the script and that cannot be used yet, as they
   *  typed it: a name in it belongs to nobody. Never empty. */
  readonly typed?: string;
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

/** What changes who plays, and as whom. */
type Casting = "add" | "remove" | "rename" | "figure" | "height" | "neck";

/** How an actor is called and drawn. */
type Part = Pick<TheaterActor, "name" | "libraryId">;

/** The script, and what is typed beside it. */
type Words = Pick<TheaterScene, "parts" | "typed">;

/** Another text, with those who came into the play for it. */
interface Rewording {
  readonly from: Words;
  readonly to: Words;
  readonly cast: readonly Pick<RemovedActor, "actorId" | "place">[];
}

/** One change of the scene, to be undone and done again. */
export interface SceneStep {
  readonly kind:
    | "keep"
    | "delete"
    | "pin"
    | "rest"
    | "text"
    | "lines"
    | Retiming
    | Tuned
    | Casting;
  /** Empty for a step that is about nobody. */
  readonly actorId: string;
  /** Of `text`. */
  readonly words?: Rewording;
  /** Whether the actor is in the play: of `add` and `remove`, and of the keep
   *  of a take whose actor had been removed. */
  readonly plays?: {
    readonly from: boolean;
    readonly to: boolean;
    /** Of `keep`: the place the actor had while removed, for the undo. */
    readonly place?: number;
  };
  /** Of `rename` and `figure`, and of the `keep` that brings an actor back
   *  whose name somebody else has by now. */
  readonly part?: { readonly from: Part; readonly to: Part };
  /** Of one with a `part` while a text waits: it with either name. */
  readonly typed?: { readonly from: string; readonly to: string };
  /** Of `height` and `neck`. */
  readonly figure?: { readonly from: OwnFigure; readonly to: OwnFigure };
  /** Of `keep`: the take that is cut; of `rest`: the one that is whole again. */
  readonly cut?: Cut;
  /** Of `pin`: what was changed. */
  readonly pinned?: PinChange;
  /** Of `voice` and `movement`. */
  readonly tuned?: Tuning;
  /** Of `lines`: which lines of the text an improvised take says. */
  readonly matched?: {
    readonly takeId: string;
    readonly lines: readonly SpokenLine[];
  };
  /** Of `move`, `crop` and `tidy`, and of the others beside a `keep`: when takes play, in the scene or waiting. */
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
  /** The actor of `draft` had been removed, and is back only as long as nobody
   *  has decided: with this place it is removed again. */
  readonly guestPlace?: number;
  /** What it was called then, where somebody else has that name by now. It has
   *  another one for as long as it is back. */
  readonly guestName?: string;
  /** The last step at the end. */
  readonly past: readonly SceneStep[];
  /** The step to do again next at the end. */
  readonly future: readonly SceneStep[];
}

/** How many can be in a play, with those who were taken out and are still
 *  needed. In AR each of them is a figure in the memory of the phone, one that
 *  this page paints in 8 MB: `MOST_FIGURES` of the play's own and as many
 *  others are 270 MB. No phone was asked how much it has. */
export const MOST_ACTORS = 24;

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
type Arriving = Span &
  Pick<WaitingTake, "againId" | "continuesId" | "leftAtS" | "over">;

/** Whether enough of `take` is before the scene's second `s` to be cut there. */
export const reachesPast = (take: Span, s: number): boolean =>
  s - take.startS >= SHORTEST_TAKE_S - ROUNDING_S;

/** The take of the scene that `take` goes on from. */
const olderOf = (
  scene: TheaterScene,
  take: Arriving,
): TheaterTake | undefined =>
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
  take: Arriving,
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
export function cutBy(scene: TheaterScene, take: Arriving): Cut | null {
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

/** The other times that the others get when the waiting take is kept: one that
 *  was acted with the text has them speak when their lines come. */
export function timesForDraft({
  scene,
  draft,
}: Pick<TheaterDocumentState, "scene" | "draft">): readonly Retimed[] {
  if (!draft?.lines || !scene.parts) return [];
  const replaced = takesReplacedBy(scene, draft);
  const cut = cutBy(scene, draft);
  const others = keptTakes(scene)
    .filter((take) => !replaced.includes(take))
    .map((o) => (o.takeId === cut?.takeId ? { ...o, lengthS: cut.to } : o));
  return timesBeside(scene.parts, draft, others);
}

/** By the take that waits: a page asks with every picture. */
const beside = new WeakMap<
  WaitingTake,
  { readonly of: TheaterScene; readonly takes: readonly TheaterTake[] }
>();

/** The kept takes, those of the others at the times that they get when the
 *  waiting take is kept. */
export function takesBeside({
  scene,
  draft,
}: Pick<TheaterDocumentState, "scene" | "draft">): readonly TheaterTake[] {
  if (!draft?.lines) return keptTakes(scene);
  const known = beside.get(draft);
  if (known?.of === scene) return known.takes;
  const times = timesForDraft({ scene, draft });
  const takes = keptTakes(scene).map((take) => {
    const to = times.find(({ takeId }) => takeId === take.takeId)?.to;
    if (to === undefined) return take;
    const { pauses: _pauses, pulledAtS: _pulled, ...rest } = take;
    return { ...rest, ...to };
  });
  beside.set(draft, { of: scene, takes });
  return takes;
}

/** The takes that are seen and heard now, each with how much of it: while one
 *  waits, as if it were kept. What `lanesOf` and the moves of a speech ask
 *  for. */
export function takesToEdit({
  scene,
  draft,
}: Pick<TheaterDocumentState, "scene" | "draft">): EditedTake[] {
  const kept = takesBeside({ scene, draft });
  if (draft === null) {
    return kept.map((take) => ({ ...take, shownS: take.lengthS }));
  }
  const replaced = takesReplacedBy(scene, draft);
  const cut = cutBy(scene, draft);
  const cutsId = olderOf(scene, draft)?.takeId ?? null;
  const goneIds = replaced.map(({ takeId }) => takeId);
  const shownOf = (take: TheaterTake): number => {
    if (goneIds.includes(take.takeId)) return 0;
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
const takesIn = ({ changes, pinned, cut, matched }: SceneStep): string[] => [
  ...(matched ? [matched.takeId] : []),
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

/** Whether the actor is in the play or can be brought back. */
export const isKnownActor = (scene: TheaterScene, actorId: string): boolean =>
  hasActor(scene, actorId) ||
  scene.removed?.some((actor) => actor.actorId === actorId) === true;

/** `scene` without the removed actors that nothing leads back to but an undo:
 *  no take in it, none of `waiting` and no line of the script. The figures
 *  that nobody names go with them. */
export function castInUse(
  scene: TheaterScene,
  waiting: readonly Pick<NewTake, "actorId">[] = [],
): TheaterScene {
  const { removed = [], figures = [], ...rest } = scene;
  const { actors, takes, parts = [] } = rest;
  const lines = parts.flatMap((part) => part.lines);
  const asked = new Set([
    ...[...takes, ...waiting].map((take) => take.actorId),
    ...lines.flatMap(({ actorId, to }) => [actorId, to]),
  ]);
  const left = removed.filter((actor) => asked.has(actor.actorId));
  const named = new Set([...actors, ...left].map((actor) => actor.libraryId));
  const own = figures.filter((one) => named.has(libraryIdOf(one.figureId)));
  return {
    ...rest,
    ...(left.length > 0 && { removed: left }),
    ...(own.length > 0 && { figures: own }),
  };
}

/** `scene` as it is once its bin was emptied. */
export function withoutBin(scene: TheaterScene): TheaterScene {
  const takeIds = binnedTakes(scene).map((take) => take.takeId);
  return theaterDocumentReducer(
    { scene, draft: null, past: [], future: [] },
    theaterDocumentActions.takesPurged({ takeIds }),
  ).scene;
}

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

/** The colon, and what counts as one when names are compared. */
const COLONS = /[:\uFF1A\uFE13\uFE55]/g;

/** `text` as the name of somebody who plays: without a colon, since the text
 *  of a play has one between a name and what is said. */
export const cleanActorName = (text: string): string | null =>
  cleanName(text.slice(0, LOOKED_AT).replace(COLONS, " "));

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

/** What is typed and is no script yet; `leftOut` hears of what is no text. */
function typedIn(value: unknown, leftOut: LeftOut): Pick<Words, "typed"> {
  if (value === undefined || value === null) return {};
  if (isTyped(value)) return { typed: value };
  leftOut("typed text", "words");
  return {};
}
const isTyped = (v: unknown): v is string =>
  typeof v === "string" && v.trim() !== "" && v.length <= MOST_TYPED;

/** Hears of a value that is left out, and where it was; `what` is said of
 *  words that somebody wrote or spoke, and of a figure. */
type LeftOut = (where: string, what?: "words" | "figure") => void;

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
  const cast = actors.map((actor, i) =>
    parseActor(actor, `scene: actor ${i + 1}`, leftOut),
  );
  const removed = removedIn(value["removed"], leftOut);
  const figures = figuresIn(value["figures"], leftOut);
  const known = [...cast, ...removed];
  const bases = known.flatMap(({ base }) => (base ? [base] : []));
  const isActor = (actorId: string): boolean =>
    known.some((actor) => actor.actorId === actorId);
  const parts = partsIn(value["parts"], isActor, leftOut);
  const scene: TheaterScene = {
    ...headIn(value, leftOut),
    actors: cast,
    ...(removed.length > 0 && { removed }),
    ...(figures.length > 0 && { figures }),
    takes: takes.map((take, i) =>
      besideBases(parseTake(take, i, leftOut), bases, leftOut),
    ),
    ...(parts && { parts }),
    ...typedIn(value["typed"], leftOut),
  };
  refuseTwins(
    "actorId",
    known.map((actor) => actor.actorId),
  );
  refuseTwins(
    "takeId",
    scene.takes.map((take) => take.takeId),
  );
  for (const { takeId, actorId, status } of scene.takes) {
    const isThere = status === "kept" ? hasActor : isKnownActor;
    if (!isThere(scene, actorId)) {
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

/** The figures in `value`. One that is none, or whose id was there before, is
 *  left out: whoever names it is drawn as a stand-in. */
function figuresIn(value: unknown, leftOut: LeftOut): OwnFigure[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    leftOut("figures", "figure");
    return [];
  }
  return value.reduce<OwnFigure[]>((known, one: unknown, i) => {
    const figure = figureIn(one);
    const isNew = !known.some((o) => o.figureId === figure?.figureId);
    if (figure !== null && isNew) return [...known, figure];
    leftOut(`figure ${i + 1}`, "figure");
    return known;
  }, []);
}

function removedIn(value: unknown, leftOut: LeftOut): RemovedActor[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("scene: removed is not a list");
  return value.map((one: unknown, i) => {
    const at = `scene: removed actor ${i + 1}`;
    const actor = parseActor(one, at, leftOut);
    const { place } = one as Readonly<Record<string, unknown>>;
    if (!Number.isInteger(place) || (place as number) < 0) {
      throw new Error(`${at} has no usable place`);
    }
    return { ...actor, place: place as number };
  });
}

function parseActor(
  value: unknown,
  at: string,
  leftOut: LeftOut,
): TheaterActor {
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
  const { pulledAtS = [], isLed = null } = value;
  const isMarks =
    Array.isArray(pulledAtS) &&
    pulledAtS.length <= MOST_PULLED &&
    pulledAtS.every(
      (s, k) => isMoment(s) && (k === 0 || s >= pulledAtS[k - 1]),
    );
  if (!isMarks) leftOut(`pulledAtS of take ${takeId}`);
  if (isLed !== null && isLed !== true) leftOut(`isLed of take ${takeId}`);
  return {
    ...{ takeId, actorId, startS, lengthS, againId },
    ...clipIn(value, at),
    ...links,
    ...(pins.length > 0 && { pins }),
    ...(lines.length > 0 && { lines }),
    ...(isMarks && pulledAtS.length > 0 && { pulledAtS }),
    ...(isLed === true && { isLed }),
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

/** The actor, also one that was removed: a change may be about it that was
 *  made before. */
const actorOf = (s: Doc, actorId: string): Draft<TheaterActor> | undefined =>
  [...s.scene.actors, ...(s.scene.removed ?? [])].find(
    (actor) => actor.actorId === actorId,
  );

/** Brings a removed actor back to its place, for good. Fine for one that
 *  plays. */
function bringActor({ scene }: Doc, actorId: string): void {
  const actor = scene.removed?.find((one) => one.actorId === actorId);
  if (actor === undefined) return;
  const { place, ...back } = actor;
  scene.actors.splice(place, 0, back);
  scene.removed = scene.removed!.filter((one) => one !== actor);
  if (scene.removed.length === 0) delete scene.removed;
}

/** Takes an actor out of the play, to come back at `place`: where it is now,
 *  unless it was removed before. Fine for one that is out. */
function removeActor({ scene }: Doc, actorId: string, was?: number): void {
  const at = scene.actors.findIndex((one) => one.actorId === actorId);
  const [actor] = at < 0 ? [] : scene.actors.splice(at, 1);
  if (actor === undefined) return;
  const place = was ?? at;
  // In an order that does not tell what was undone in between.
  scene.removed = [...(scene.removed ?? []), { ...actor, place }].sort(
    (a, b) => (a.actorId < b.actorId ? -1 : 1),
  );
}

/** Has the actor of the take that waits in the play, for as long as it does,
 *  under a name that nobody else has. */
function bringGuest(s: Doc): void {
  const { removed = [] } = s.scene;
  const guest = removed.find((one) => one.actorId === s.draft?.actorId);
  if (guest === undefined) return;
  s.guestPlace = guest.place;
  bringActor(s, guest.actorId);
  const others = s.scene.actors.filter((o) => o.actorId !== guest.actorId);
  const name = freeName(
    guest.name,
    others.map((one) => one.name),
  );
  if (name === guest.name) return;
  s.guestName = guest.name;
  actorOf(s, guest.actorId)!.name = name;
}

/** The play as it is without the take that waits. */
function removeGuest(s: Doc): void {
  if (s.draft && s.guestPlace !== undefined) {
    const { actorId } = s.draft;
    if (s.guestName !== undefined) actorOf(s, actorId)!.name = s.guestName;
    removeActor(s, actorId, s.guestPlace);
  }
  delete s.guestPlace;
  delete s.guestName;
}

/** The actor of a step comes or goes, or is called or drawn otherwise, among
 *  those who play for good: a place that counted a guest, or a name that gave
 *  way to one, would be another one once that is gone. */
function setCast(s: Doc, step: SceneStep, side: "from" | "to"): void {
  const { actorId, plays, part } = step;
  if (plays === undefined && part === undefined) return;
  removeGuest(s);
  if (plays?.[side] === true) bringActor(s, actorId);
  else if (plays) removeActor(s, actorId, plays.place);
  if (part) Object.assign(actorOf(s, actorId)!, part[side]);
  bringGuest(s);
}

/** What is typed, once the actor of a step is called as at `side` of it. */
function typedAs(
  { scene }: Doc,
  { actorId, part, typed }: Pick<SceneStep, "actorId" | "part" | "typed">,
  side: "from" | "to",
): string | undefined {
  const isOther = part !== undefined && part.from.name !== part.to.name;
  if (scene.typed === undefined || !isOther) return scene.typed;
  // Two names may have become one in it: only what it was tells them apart.
  if (typed && scene.typed === typed[side === "to" ? "from" : "to"]) {
    return typed[side];
  }
  const cast = [...scene.actors, ...(scene.removed ?? [])];
  const next = renamedIn(scene.typed, cast, actorId, part[side].name);
  return isTyped(next) ? next : scene.typed;
}

/** Puts `figure` in place of the one with its id, or adds it. */
function setFigure({ scene }: Doc, figure: OwnFigure): void {
  const { figures = [] } = scene;
  const at = figures.findIndex((one) => one.figureId === figure.figureId);
  figures[at < 0 ? figures.length : at] = figure;
  scene.figures = figures;
}

const countOf = ({ actors, removed = [] }: TheaterScene): number =>
  actors.length + removed.length;

/** How many more can play. */
export const actorsLeft = ({
  scene,
  draft,
}: Pick<TheaterDocumentState, "scene" | "draft">): number =>
  Math.max(0, MOST_ACTORS - countOf(castInUse(scene, draft ? [draft] : [])));

/** What a play has as many of as it can: of all who play in it, or of figures
 *  of its own; `null` while somebody drawn by such a figure can be added. With
 *  `insteadOf` this actor gets another figure: nobody is added then, and the
 *  figure it has now counts only when somebody else needs it. */
export function fullOf(
  { scene, draft }: Pick<TheaterDocumentState, "scene" | "draft">,
  insteadOf: string | null = null,
): "actors" | "figures" | null {
  const others = scene.actors.filter((one) => one.actorId !== insteadOf);
  const waiting = draft ? [draft] : [];
  const inUse = castInUse({ ...scene, actors: others }, waiting);
  const { figures = [] } = inUse;
  if (insteadOf === null && countOf(inUse) >= MOST_ACTORS) return "actors";
  return figures.length >= MOST_FIGURES ? "figures" : null;
}

/** How an actor is to be drawn: as a figure that the page knows or the play
 *  has, or as a new one of the play, whose picture is on the disk. */
type Looks = { readonly libraryId: string } | { readonly figure: OwnFigure };

/** The `libraryId` of `looks`, whose figure the play has from here on; `null`
 *  when it cannot be had. It is for `actorId`, or for somebody new. */
function takeLooks(
  s: Doc,
  looks: Looks,
  actorId: string | null = null,
): string | null {
  const { scene } = s;
  if ("libraryId" in looks) {
    const { libraryId } = looks;
    const isThere =
      !isOwnId(libraryId) || figureNamed(scene.figures, libraryId);
    return libraryId !== "" && isThere ? libraryId : null;
  }
  const figure = figureIn(looks.figure);
  if (figure === null) return null;
  const libraryId = libraryIdOf(figure.figureId);
  if (figureNamed(scene.figures, libraryId)) return null;
  if (fullOf(s, actorId) !== null) return null;
  setFigure(s, figure);
  return libraryId;
}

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

/** The text of `side`, and those who came for it. What was typed since the
 *  step stays: nothing else has it. */
function setWords(
  s: Doc,
  { from, to, cast }: Rewording,
  side: "from" | "to",
): void {
  const [words, others] = side === "to" ? [to, from] : [from, to];
  removeGuest(s);
  if (side === "to") for (const { actorId } of cast) bringActor(s, actorId);
  else {
    for (const { actorId, place } of [...cast].reverse()) {
      removeActor(s, actorId, place);
    }
  }
  bringGuest(s);
  const { scene } = s;
  if (words.parts === undefined) delete scene.parts;
  else scene.parts = words.parts as Draft<ScriptPart[]>;
  if (scene.typed !== others.typed) return;
  if (words.typed === undefined) delete scene.typed;
  else scene.typed = words.typed;
}

function setSide(s: Doc, step: Draft<SceneStep>, side: "from" | "to"): void {
  const { actorId, changes, pinned, tuned, cut, matched, over } = step;
  const { times = [] } = step;
  const { typed: was } = s.scene;
  const typed = typedAs(s, step, side);
  setCast(s, step, side);
  if (was !== undefined && typed !== undefined) {
    s.scene.typed = typed;
    // For the way back, also when this side did not change it: whose a name in
    // it is cannot be told once somebody else is called the same.
    if (step.part) {
      step.typed =
        side === "to" ? { from: was, to: typed } : { from: typed, to: was };
    }
  }
  if (step.words) setWords(s, step.words, side);
  if (step.figure) setFigure(s, step.figure[side]);
  if (cut !== undefined) takeOf(s, cut.takeId)!.lengthS = cut[side];
  if (matched) {
    const take = takeOf(s, matched.takeId)!;
    if (side === "to") take.lines = [...matched.lines];
    else delete take.lines;
  }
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
    const take = takeOf(s, change.takeId)!;
    take.status = change[side];
  }
  if (tuned !== undefined) tune(s, actorId, tuned.of, tuned[side]);
  if (pinned === undefined) return;
  if (pinned.takeId === null) {
    const actor = actorOf(s, actorId)!;
    const base = pinned[side];
    if (base === null) delete actor.base;
    else actor.base = base;
    return;
  }
  const take = takeOf(s, pinned.takeId)!;
  const pins = pinned[side];
  if (pins.length === 0) delete take.pins;
  else take.pins = pins;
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

/** `take` waits, with its actor in the play. */
function putDraft(s: Doc, take: WaitingTake): void {
  s.draft = take as Draft<WaitingTake>;
  bringGuest(s);
}

/** Nothing waits any more, and an actor that was back for it is gone again.
 *  Returns what waited. */
function takeDraft(s: Doc): Draft<WaitingTake> | null {
  const { draft } = s;
  removeGuest(s);
  s.draft = null;
  return draft;
}

/** The scene as a file has it: an actor who is back only while a take of theirs
 *  waits is out in it, for nobody has decided yet. */
export const sceneToStore = (s: TheaterDocumentState): TheaterScene =>
  createNextState(s, removeGuest).scene;

/** Does `step` for the first time; what was undone before is gone. */
function doStep(s: Doc, step: Draft<SceneStep>): void {
  setSide(s, step, "to");
  s.past.push(step);
  s.future = [];
}

/** Whether `step` would take out the actor of the take that waits. */
const isNeeded = (
  { draft }: Doc,
  { plays, actorId, words }: SceneStep,
  side: "from" | "to",
): boolean =>
  (plays?.[side] === false && draft?.actorId === actorId) ||
  (side === "from" &&
    words?.cast.some((one) => one.actorId === draft?.actorId) === true);

/** Somebody who comes into the play: one who was taken out, or a new one. */
export type Coming = Pick<TheaterActor, "actorId" | "name" | "libraryId">;

/** Another name or figure for an actor; `null` when there is none. */
function recast(
  s: Doc,
  kind: "rename" | "figure",
  actorId: string,
  change: { readonly [K in keyof Part]?: Part[K] | null },
): void {
  const actor = s.scene.actors.find((one) => one.actorId === actorId);
  if (actor === undefined || Object.values(change).includes(null)) return;
  const { name, libraryId } = actor;
  if (
    (change.name ?? name) === name &&
    (change.libraryId ?? libraryId) === libraryId
  )
    return;
  const isGuest = s.draft?.actorId === actorId;
  const own = isGuest ? (s.guestName ?? name) : name;
  const from: Part = { name: own, libraryId };
  const part = { from, to: { ...from, ...change } as Part };
  doStep(s, { kind, actorId, changes: [], part });
}

/** Whether nothing beside who plays, or did, is in the play: no take, name or
 *  text. */
const isUnacted = ({ scene, draft }: Doc): boolean =>
  scene.name === undefined &&
  scene.parts === undefined &&
  scene.typed === undefined &&
  scene.takes.length === 0 &&
  draft === null;

/** Whether nothing beside its actors was in it either: nobody who was taken
 *  out, no figure, and nothing to undo or redo. */
const isUnused = (s: Doc): boolean =>
  isUnacted(s) &&
  s.scene.removed === undefined &&
  s.scene.figures === undefined &&
  s.past.length + s.future.length === 0;

/** Whether `parts` are a script that the play can hold once `coming` are in
 *  it. */
function isScript(
  { scene }: Doc,
  parts: readonly ScriptPart[],
  coming: readonly RemovedActor[],
): boolean {
  const lines = parts.flatMap((part) => part.lines);
  const ids = new Set(lines.map(({ id }) => id));
  const isSaid = ({ actorId }: ScriptPart["lines"][number]): boolean =>
    isKnownActor(scene, actorId) ||
    coming.some((one) => one.actorId === actorId);
  return (
    tooMuchIn(lines) === null &&
    ids.size === lines.length &&
    !ids.has("") &&
    lines.every(isSaid)
  );
}

const wordsOf = (parts: readonly ScriptPart[], typed?: string): Words => ({
  ...(parts.length > 0 && { parts }),
  ...(typed !== undefined && { typed }),
});

/** Those of `coming` who are new are out of the play until their step brings
 *  them in. */
function standBy({ scene }: Doc, coming: readonly RemovedActor[]): void {
  const { removed = [] } = scene;
  const isNew = ({ actorId }: RemovedActor): boolean =>
    !removed.some((one) => one.actorId === actorId);
  const all = [...removed, ...coming.filter(isNew)];
  if (all.length > 0) scene.removed = all as Draft<RemovedActor[]>;
}

/** Those who come with a text, as they are while they are out; `null` when one
 *  of them cannot, or all of them are more than can play. */
function comingIn(s: Doc, cast: readonly Coming[]): RemovedActor[] | null {
  if (cast.length === 0) return [];
  const { scene, draft } = current(s);
  const { removed = [] } = scene;
  let place = sceneToStore(current(s)).actors.length;
  const coming = cast.flatMap(({ actorId, name, libraryId }) => {
    const out = removed.find((one) => one.actorId === actorId);
    if (out !== undefined) return [out];
    const clean = cleanActorName(name);
    const isThere = !isOwnId(libraryId) && libraryId !== "";
    const isNew = isId(actorId) && !hasActor(scene, actorId);
    if (!isNew || clean === null || !isThere) return [];
    return [{ actorId, libraryId, name: clean, place: place++ }];
  });
  const ids = coming.map((one) => one.actorId);
  if (new Set(ids).size < cast.length) return null;
  const actors = [...scene.actors, ...coming];
  const left = removed.filter((one) => !ids.includes(one.actorId));
  const full = { ...scene, actors, removed: left };
  const n = countOf(castInUse(full, draft ? [draft] : []));
  return n > MOST_ACTORS ? null : coming;
}

const isSameFigure = (a: OwnFigure, b: OwnFigure): boolean =>
  a.heightM === b.heightM &&
  a.crownTop === b.crownTop &&
  a.neck === b.neck &&
  a.neckX === b.neckX;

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
 *  there or can be brought back, its id is new and names a folder, and a scene file that holds it
 *  can be read back. `take` may come from a file that a crash left behind. */
export const isRecordable = (
  { scene, draft }: Pick<TheaterDocumentState, "scene" | "draft">,
  take: NewTake,
): boolean =>
  draft === null &&
  isId(take.takeId) &&
  !scene.takes.some((o) => o.takeId === take.takeId) &&
  isKnownActor(scene, take.actorId) &&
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
     *  it. An actor that was removed is back with it, and stays if the take
     *  is kept. */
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
      putDraft(s, withLeft(s.scene, draft));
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
      const times = timesForDraft(s);
      const isAsActed = older ? older.asActed : payload.asActed;
      for (const take of s.scene.takes) {
        if (take.status === "dropped") take.status = "deleted";
      }
      s.scene.takes.push({
        ...draft,
        ...(isAsActed && { asActed: true }),
        status: "deleted",
      });
      const { guestPlace: place, guestName: was } = s;
      const { name, libraryId } = actorOf(s, actorId)!;
      takeDraft(s);
      doStep(s, {
        kind: "keep",
        actorId,
        ...(place !== undefined && {
          plays: { from: false, to: true, place },
        }),
        ...(was !== undefined && {
          part: { from: { name: was, libraryId }, to: { name, libraryId } },
        }),
        changes: [
          { takeId, from: "deleted", to: "kept" },
          ...leaving(replaced),
        ],
        ...(cut && { cut }),
        ...(times.length > 0 && { times: times as Draft<Retimed[]> }),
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
      const draft = takeDraft(s);
      if (draft !== null) s.scene.takes.push(binned(draft));
    },
    /** The take dropped last waits again, and its actor is back. One that
     *  waited goes to the far end of the row, so that asking again comes back
     *  to it. */
    takeBroughtBack(s) {
      const back = lastDropped(s.scene);
      if (back === undefined) return;
      s.scene.takes = s.scene.takes.filter((t) => t.takeId !== back.takeId);
      const waited = takeDraft(s);
      if (waited) s.scene.takes.unshift(binned(waited));
      const { status: _status, ...draft } = back;
      putDraft(s, draft);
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
      const from = actorOf(s, actorId)?.[of] ?? null;
      const to = settingsIn(settings);
      if (!hasActor(s.scene, actorId) || isSameSettings(from, to)) return;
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
    /** The stage of a new play is empty: whoever plays is put there. Only for
     *  one with those of a new play and nothing else in it, whatever was tried
     *  and undone: that is forgotten. No step. The caller knows of no take
     *  that is not in this state. */
    castEmptied(s) {
      const isNew =
        JSON.stringify(s.scene.actors) === JSON.stringify(NEW_SCENE.actors);
      if (!isNew || !isUnacted(s)) return;
      s.scene.actors = [];
      delete s.scene.removed;
      delete s.scene.figures;
      s.past = [];
      s.future = [];
    },
    /** A play in which nobody and nothing is or was counts as a new one, with
     *  those who can play in any. No step. The same holds for its caller. */
    castLeft(s) {
      if (s.scene.actors.length > 0 || !isUnused(s)) return;
      s.scene.actors = NEW_SCENE.actors.map(
        (actor) => ({ ...actor }) as Draft<TheaterActor>,
      );
    },
    /** Another one plays, the last in the row, without a take. Not when the
     *  play knows somebody of that id, or has as many actors or figures as it
     *  can. */
    actorAdded(
      s,
      {
        payload: { actorId, name, ...looks },
      }: PayloadAction<Pick<TheaterActor, "actorId" | "name"> & Looks>,
    ) {
      const clean = cleanActorName(name);
      if (!isId(actorId) || isKnownActor(s.scene, actorId)) return;
      if (clean === null || fullOf(s) === "actors") return;
      const libraryId = takeLooks(s, looks);
      if (libraryId === null) return;
      const place = sceneToStore(current(s)).actors.length;
      const actor = { actorId, libraryId, name: clean, place };
      s.scene.removed = [...(s.scene.removed ?? []), actor];
      const plays = { from: false, to: true };
      doStep(s, { kind: "add", actorId, changes: [], plays });
    },
    /** Its takes in the scene go to the bin. Not while a take waits. */
    actorRemoved(s, { payload }: PayloadAction<{ readonly actorId: string }>) {
      const { actorId } = payload;
      if (s.draft !== null || !hasActor(s.scene, actorId)) return;
      const own = keptTakes(s.scene).filter((o) => o.actorId === actorId);
      doStep(s, {
        ...{ kind: "remove", actorId, plays: { from: true, to: false } },
        changes: own.map(({ takeId }) => ({
          ...{ takeId, from: "kept", to: "deleted" },
        })),
      });
    },
    /** With `goesOn` the name is written further: when the last step named the
     *  same actor, both are one step, or none when the first name is back. */
    actorRenamed(
      s,
      {
        payload: { actorId, name: text, goesOn },
      }: PayloadAction<
        Pick<TheaterActor, "actorId" | "name"> & { readonly goesOn?: true }
      >,
    ) {
      const name = cleanActorName(text);
      if (name === null) return;
      const last = s.past.at(-1);
      if (goesOn && last?.kind === "rename" && last.actorId === actorId) {
        s.past.pop();
        setSide(s, last, "from");
      }
      recast(s, "rename", actorId, { name });
    },
    /** Another figure for an actor. Its takes stay as they are. */
    actorRecast(
      s,
      {
        payload: { actorId, ...looks },
      }: PayloadAction<Pick<TheaterActor, "actorId"> & Looks>,
    ) {
      if (!hasActor(s.scene, actorId)) return;
      const libraryId = takeLooks(s, looks, actorId);
      recast(s, "figure", actorId, { libraryId });
    },
    /** Another height, or another place of crown and neck in the picture, for
     *  the own figure of an actor. Whoever else is drawn as it changes too. */
    figureChanged(
      s,
      {
        payload: { actorId, change },
      }: PayloadAction<
        Pick<TheaterActor, "actorId"> & { readonly change: FigureChange }
      >,
    ) {
      const actor = s.scene.actors.find((one) => one.actorId === actorId);
      const from = actor && figureNamed(s.scene.figures, actor.libraryId);
      const to = from && figureIn({ ...from, ...change });
      if (!from || !to || isSameFigure(from, to)) return;
      const kind = from.heightM === to.heightM ? "neck" : "height";
      doStep(s, { kind, actorId, changes: [], figure: { from, to } });
    },
    /** Another text, or none without a line, and in the same step those who
     *  come into the play for it: who was taken out comes back, any other one
     *  is new. What was typed is gone, for this is what became of it. Nothing
     *  happens when that is more than a play can hold, when a line belongs to
     *  nobody, or two have one id. No step when it says the same. `isLess`: not
     *  all that was typed is in it, and the undo leads back to that. */
    textSet(
      s,
      {
        payload: { parts: given, cast = [], isLess = false },
      }: PayloadAction<{
        readonly parts: readonly ScriptPart[];
        readonly cast?: readonly Coming[];
        readonly isLess?: boolean;
      }>,
    ) {
      const parts = given.filter(({ lines }) => lines.length > 0);
      const coming = comingIn(s, cast);
      if (coming === null || !isScript(s, parts, coming)) return;
      const { parts: old = [], typed } = current(s).scene;
      const isTakenOut = parts.length === 0 && typed !== undefined;
      const isSame = JSON.stringify(old) === JSON.stringify(parts);
      const isStep = !isSame || isTakenOut || (isLess && typed !== undefined);
      if (!isStep && coming.length === 0) {
        delete s.scene.typed;
        return;
      }
      standBy(s, coming);
      if (parts.length > 0) delete s.scene.typed;
      const words: Rewording = {
        // An undo of what was typed and used leads to the text before it.
        from: wordsOf(old, isTakenOut || isLess ? typed : undefined),
        to: wordsOf(parts),
        cast: coming.map(({ actorId, place }) => ({ actorId, place })),
      };
      const step: SceneStep = { kind: "text", actorId: "", changes: [], words };
      doStep(s, step as Draft<SceneStep>);
    },
    /** Somebody has looked at it: this improvised take says these lines of
     *  the text. When it plays stays as it is. */
    linesMatched(
      s,
      {
        payload: { takeId, lines },
      }: PayloadAction<NonNullable<SceneStep["matched"]>>,
    ) {
      const take = keptTakes(s.scene).find((one) => one.takeId === takeId);
      if (!take || take.lines || lines.length === 0) return;
      const { actorId } = take;
      const matched = { takeId, lines: [...lines] };
      doStep(s, { kind: "lines", actorId, changes: [], matched });
    },
    /** What is typed and is no text of the play yet, `null` for nothing. No
     *  step: it is what a person is still at. */
    textTyped(s, { payload }: PayloadAction<string | null>) {
      if (isTyped(payload)) s.scene.typed = payload;
      else if (payload === null) delete s.scene.typed;
    },
    undone(s) {
      const step = s.past.at(-1);
      if (step === undefined || isNeeded(s, step, "from")) return;
      s.past.pop();
      setSide(s, step, "from");
      s.future.push(step);
    },
    redone(s) {
      const step = s.future.at(-1);
      if (step === undefined || isNeeded(s, step, "to")) return;
      s.future.pop();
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
        if (step.matched && gone.has(step.matched.takeId)) delete step.matched;
      }
      for (const step of [...s.past, ...s.future]) {
        if (!step.times) continue;
        step.times = step.times.filter((one) => !gone.has(one.takeId));
      }
      s.past = s.past.filter(
        ({ changes, pinned, tuned, cut, times = [], ...step }) =>
          changes.length > 0 ||
          times.length > 0 ||
          step.plays ||
          step.part ||
          step.figure ||
          step.words ||
          step.matched ||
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
