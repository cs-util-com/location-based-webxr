/**
 * The scene a creator acts out: its actors and every take of them, which of
 * the takes are in the scene, and the history of those choices. A take that
 * leaves the scene keeps its entry until it is purged.
 *
 * It knows nothing of tours, AR or pages, so any host can load a scene.
 *
 * @see theater-document.ts.md
 */

import { createSlice, type Draft, type PayloadAction } from "@reduxjs/toolkit";
import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";

/** Where a creator put a figure at one moment of a take, as the difference to
 *  what was recorded. */
export interface Pin {
  /** Seconds into the take; also before its start or after its end. */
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
  /** The point of the ground, `[x, z]`, over which the figure was recorded at
   *  that moment: the takes are turned about it. */
  readonly around: readonly [x: number, z: number];
}

interface TheaterActor {
  readonly actorId: string;
  /** The figure it is drawn as: `builtin:<name>`, or a library's own id. */
  readonly libraryId: string;
  readonly name: string;
  readonly base?: ActorBase;
}

const TAKE_STATUSES = ["kept", "dropped", "replaced", "deleted"] as const;
type TakeStatus = (typeof TAKE_STATUSES)[number];

/** A take before its creator has decided about it. */
export interface NewTake {
  /** Also the name of the folder that holds its files. */
  readonly takeId: string;
  readonly actorId: string;
  /** Seconds in the scene. */
  readonly startS: number;
  readonly lengthS: number;
  /** The take it was made again for: keeping this one replaces it. */
  readonly againId: string | null;
  /** Ascending, never empty; the actor's base is not one of them. */
  readonly pins?: readonly Pin[];
}

interface TheaterTake extends NewTake {
  /**
   * `kept`: in the scene. `dropped`: not kept, or asked for from the bin;
   * offered until the next take is kept. `replaced`: a newer take stands in its
   * place. `deleted`: taken out.
   */
  readonly status: TakeStatus;
}

/** What a scene file holds, as it is. */
export interface TheaterScene {
  readonly version: 1;
  readonly actors: readonly TheaterActor[];
  readonly takes: readonly TheaterTake[];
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

/** One change of the scene, to be undone and done again. */
interface SceneStep {
  readonly kind: "keep" | "delete" | "pin";
  readonly actorId: string;
  /** Of `pin`: what was changed. */
  readonly pinned?: PinChange;
  readonly changes: readonly {
    readonly takeId: string;
    readonly from: TakeStatus;
    readonly to: TakeStatus;
  }[];
}

export interface TheaterDocumentState {
  readonly scene: TheaterScene;
  /** The take that waits for its decision. It is not in the file yet. */
  readonly draft: NewTake | null;
  /** The last step at the end. */
  readonly past: readonly SceneStep[];
  /** The step to do again next at the end. */
  readonly future: readonly SceneStep[];
}

/** A scene without takes, its actors the figures the app draws itself. */
export const NEW_SCENE: TheaterScene = {
  version: 1,
  actors: [
    { actorId: "king", libraryId: "builtin:king", name: "King" },
    { actorId: "jester", libraryId: "builtin:jester", name: "Jester" },
    { actorId: "squirrel", libraryId: "builtin:squirrel", name: "Squirrel" },
  ],
  takes: [],
};

/** No scene is so long: a pin further from its take is no pin, seconds. The
 *  way up to a pin is walked in small steps. */
const FARTHEST_PIN_S = 3600;

/** Two pins of a take are further apart: nearer than this it is the same
 *  one, seconds. */
export const SAME_MOMENT_S = 0.05;

/** The shortest take: a figure that only blinks could not be tapped. */
export const SHORTEST_TAKE_S = 0.3;

// ---- questions about a scene ----

type Span = Pick<NewTake, "actorId" | "startS" | "lengthS">;

const endOf = (take: Span): number => take.startS + take.lengthS;

/** Two takes that only touch do not overlap. */
const overlap = (a: Span, b: Span): boolean =>
  a.actorId === b.actorId && a.startS < endOf(b) && b.startS < endOf(a);

/** The takes in the scene, the one kept last at the end. */
export const keptTakes = ({ takes }: TheaterScene): TheaterTake[] =>
  takes.filter((take) => take.status === "kept");

/** The takes that were dropped, replaced or deleted. */
export const binnedTakes = ({ takes }: TheaterScene): TheaterTake[] =>
  takes.filter((take) => take.status !== "kept");

/** The takes that keeping `take` replaces: the same actor's that it overlaps
 *  (nobody meets themselves), and the one it was made again for. */
export const takesReplacedBy = (
  scene: TheaterScene,
  take: Span & Pick<NewTake, "againId">,
): TheaterTake[] =>
  keptTakes(scene).filter((o) => o.takeId === take.againId || overlap(o, take));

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
const takesIn = ({ changes, pinned }: SceneStep): string[] => [
  ...changes.map((change) => change.takeId),
  ...(pinned?.takeId ? [pinned.takeId] : []),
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
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

const isStart = (v: unknown): v is number => isFiniteNumber(v) && v >= 0;
const isLength = (v: unknown): v is number => isFiniteNumber(v) && v > 0;

const isTriple = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every(isFiniteNumber);

/** The pin in `value`, or `null`: it is none. */
function pinIn(value: unknown): Pin | null {
  if (!isJsonObject(value)) return null;
  const { atS, shift, turn, size, nod, roll, lookAt = null } = value;
  const areNumbers =
    isFiniteNumber(atS) &&
    Math.abs(atS) <= FARTHEST_PIN_S &&
    isFiniteNumber(turn) &&
    isFiniteNumber(nod) &&
    isFiniteNumber(roll);
  const isWhole = areNumbers && isTriple(shift) && isLength(size);
  if (!isWhole || (lookAt !== null && !isId(lookAt))) return null;
  return { atS, shift, turn, size, nod, roll, lookAt };
}

function baseIn(value: unknown): ActorBase | null {
  const pin = pinIn(value);
  if (pin === null || !isJsonObject(value)) return null;
  const { takeId, around } = value;
  return isId(takeId) && isPair(around) ? { ...pin, takeId, around } : null;
}

const isSameMoment = (a: Pin, b: Pin): boolean =>
  Math.abs(a.atS - b.atS) < SAME_MOMENT_S;

/** `pins` with `pin`, in place of one at the same moment. */
const withPin = (pins: readonly Pin[], pin: Pin): Pin[] =>
  [...pins.filter((o) => !isSameMoment(o, pin)), pin].sort(
    (a, b) => a.atS - b.atS,
  );

/** Hears of a value that is left out, and where it was. */
type LeftOut = (where: string) => void;

/**
 * The scene in a parsed scene file. Throws an `Error` that says where the
 * file is wrong. A `libraryId` nobody knows is not wrong: the host shows a
 * placeholder. Neither is a broken pin or base, which would hide every take:
 * it is left out, and `leftOut` hears of it.
 */
export function parseTheaterScene(
  value: unknown,
  leftOut: LeftOut = () => undefined,
): TheaterScene {
  if (!isJsonObject(value)) throw new Error("scene: not an object");
  const { version, actors, takes } = value;
  if (version !== 1) {
    throw new Error(`scene: unknown version ${JSON.stringify(version)}`);
  }
  if (!Array.isArray(actors)) throw new Error("scene: actors is not a list");
  if (!Array.isArray(takes)) throw new Error("scene: takes is not a list");
  const scene: TheaterScene = {
    version,
    actors: actors.map((actor, i) => parseActor(actor, i, leftOut)),
    takes: takes.map((take, i) => parseTake(take, i, leftOut)),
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
    const other = kept.find((o) => o !== take && overlap(o, take));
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
  const actor = { actorId, libraryId, name };
  const { base = null } = value;
  if (base === null) return actor;
  const whole = baseIn(base);
  if (whole !== null) return { ...actor, base: whole };
  leftOut(`base of actor ${actorId}`);
  return actor;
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
  const take = { takeId, actorId, startS, lengthS, againId, status };
  const pins = parsePins(value["pins"] ?? [], takeId, leftOut);
  return pins.length === 0 ? take : { ...take, pins };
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

function setSide(
  s: Doc,
  { actorId, changes, pinned }: SceneStep,
  side: "from" | "to",
): void {
  for (const change of changes) {
    takeOf(s, change.takeId)!.status = change[side];
  }
  if (pinned === undefined) return;
  if (pinned.takeId === null) {
    const actor = s.scene.actors.find((o) => o.actorId === actorId)!;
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
  s.scene.actors.find((actor) => actor.actorId === actorId)?.base ?? null;

/** Does `step` for the first time; what was undone before is gone. */
function doStep(s: Doc, step: Draft<SceneStep>): void {
  setSide(s, step, "to");
  s.past.push(step);
  s.future = [];
}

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
    /** A take ended, or an interrupted one was found. It never takes the
     *  place of another that waits. A take it was made for that the scene does
     *  not know is forgotten. */
    takeRecorded(s, { payload }: PayloadAction<NewTake>) {
      if (!isRecordable(s, payload)) return;
      const { againId } = payload;
      const isKnown = s.scene.takes.some((t) => t.takeId === againId);
      s.draft = {
        ...payload,
        againId: isKnown ? againId : null,
      } as Draft<NewTake>;
    },
    /** Named by its id, so that a late answer keeps no other take. */
    takeKept(s, { payload }: PayloadAction<{ takeId: string }>) {
      const { draft } = s;
      if (draft?.takeId !== payload.takeId) return;
      const { takeId, actorId } = draft;
      const replaced = takesReplacedBy(s.scene, draft);
      for (const take of s.scene.takes) {
        if (take.status === "dropped") take.status = "deleted";
      }
      s.scene.takes.push({ ...draft, status: "deleted" });
      s.draft = null;
      doStep(s, {
        kind: "keep",
        actorId,
        changes: [
          { takeId, from: "deleted", to: "kept" },
          ...replaced.map((o) => ({
            takeId: o.takeId,
            from: "kept" as const,
            to: "replaced" as const,
          })),
        ],
      });
    },
    takeDropped(s) {
      if (s.draft === null) return;
      s.scene.takes.push({ ...s.draft, status: "dropped" });
      s.draft = null;
    },
    /** The take dropped last waits again. One that waited goes to the far end
     *  of the row, so that asking again comes back to it. */
    takeBroughtBack(s) {
      const back = lastDropped(s.scene);
      if (back === undefined) return;
      s.scene.takes = s.scene.takes.filter((t) => t.takeId !== back.takeId);
      if (s.draft) s.scene.takes.unshift({ ...s.draft, status: "dropped" });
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
     *  a pin at the same moment. The first pin of an actor is its base;
     *  `around` is where the figure was recorded at that moment. */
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
      const isBase =
        base === null || (base.takeId === takeId && isSameMoment(base, clean));
      if (!isBase) {
        const to = withPin(from, clean);
        doStep(s, pinStep(actorId, { takeId, from: [...from], to }));
        return;
      }
      const to = baseIn({ ...clean, takeId, around });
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
      const take = takeOf(s, takeId);
      if (take?.status !== "kept") return;
      const { actorId, pins: from = [] } = take;
      const isIt = (pin: Pin): boolean =>
        Math.abs(pin.atS - atS) < SAME_MOMENT_S;
      const base = baseOf(s, actorId);
      if (base?.takeId === takeId && isIt(base)) {
        doStep(s, pinStep(actorId, { takeId: null, from: base, to: null }));
        return;
      }
      const to = from.filter((pin) => !isIt(pin));
      if (to.length === from.length) return;
      doStep(s, pinStep(actorId, { takeId, from: [...from], to }));
    },
    /** Another base for an actor, or none: its take may be gone. */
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
      doStep(s, pinStep(actorId, { takeId: null, from, to }));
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
      }
      // An undo still brings back what the step did to the other takes.
      for (const step of s.past) {
        step.changes = step.changes.filter((c) => !gone.has(c.takeId));
      }
      s.past = s.past.filter(
        ({ changes, pinned }) =>
          changes.length > 0 || (pinned && !gone.has(pinned.takeId ?? "")),
      );
      // A redo would take out what a purged take had replaced and put nothing
      // in its place, and the steps after it build on it.
      const broken = s.future.map((step) =>
        takesIn(step).some((takeId) => gone.has(takeId)),
      );
      s.future = s.future.slice(broken.lastIndexOf(true) + 1);
    },
  },
});

export const theaterDocumentActions = theaterDocumentSlice.actions;
export const theaterDocumentReducer = theaterDocumentSlice.reducer;
