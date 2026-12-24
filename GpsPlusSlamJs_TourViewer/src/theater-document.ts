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

interface TheaterActor {
  readonly actorId: string;
  /** The figure it is drawn as: `builtin:<name>`, or a library's own id. */
  readonly libraryId: string;
  readonly name: string;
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

/** One change of the scene, to be undone and done again. */
interface SceneStep {
  readonly kind: "keep" | "delete";
  readonly actorId: string;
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

/** The takes in the bin that no undo and no redo leads back to: nothing else
 *  would, once the page that made the history is gone. */
export function binToOffer({
  scene,
  past,
  future,
}: Pick<TheaterDocumentState, "scene" | "past" | "future">): TheaterTake[] {
  const named = new Set(
    [...past, ...future].flatMap((step) => step.changes.map((c) => c.takeId)),
  );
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

/**
 * The scene in a parsed scene file. Throws an `Error` that says where the
 * file is wrong. A `libraryId` nobody knows is not wrong: the host shows a
 * placeholder.
 */
export function parseTheaterScene(value: unknown): TheaterScene {
  if (!isJsonObject(value)) throw new Error("scene: not an object");
  const { version, actors, takes } = value;
  if (version !== 1) {
    throw new Error(`scene: unknown version ${JSON.stringify(version)}`);
  }
  if (!Array.isArray(actors)) throw new Error("scene: actors is not a list");
  if (!Array.isArray(takes)) throw new Error("scene: takes is not a list");
  const scene: TheaterScene = {
    version,
    actors: actors.map(parseActor),
    takes: takes.map(parseTake),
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

function parseActor(value: unknown, i: number): TheaterActor {
  const at = `scene: actor ${i + 1}`;
  if (!isJsonObject(value)) throw new Error(`${at} is not an object`);
  const { actorId, libraryId, name } = value;
  if (!isId(actorId)) throw new Error(`${at} has no usable actorId`);
  if (typeof libraryId !== "string" || libraryId === "") {
    throw new Error(`${at} has no libraryId`);
  }
  if (typeof name !== "string") throw new Error(`${at} has no name`);
  return { actorId, libraryId, name };
}

function parseTake(value: unknown, i: number): TheaterTake {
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
  return { takeId, actorId, startS, lengthS, againId, status };
}

function refuseTwins(name: string, ids: readonly string[]): void {
  const twin = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twin !== undefined) throw new Error(`scene: ${name} ${twin} twice`);
}

// ---- the changes ----

type Doc = Draft<TheaterDocumentState>;

const takeOf = (s: Doc, takeId: string): Draft<TheaterTake> | undefined =>
  s.scene.takes.find((take) => take.takeId === takeId);

function setStatuses(s: Doc, step: SceneStep, side: "from" | "to"): void {
  for (const change of step.changes) {
    takeOf(s, change.takeId)!.status = change[side];
  }
}

/** Does `step` for the first time; what was undone before is gone. */
function doStep(s: Doc, step: Draft<SceneStep>): void {
  setStatuses(s, step, "to");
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
      s.draft = { ...payload, againId: isKnown ? againId : null };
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
      s.draft = draft;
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
    undone(s) {
      const step = s.past.pop();
      if (step === undefined) return;
      setStatuses(s, step, "from");
      s.future.push(step);
    },
    redone(s) {
      const step = s.future.pop();
      if (step === undefined) return;
      setStatuses(s, step, "to");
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
      s.past = s.past.filter((step) => step.changes.length > 0);
      // A redo would take out what a purged take had replaced and put nothing
      // in its place, and the steps after it build on it.
      const broken = s.future.map((step) =>
        step.changes.some((c) => gone.has(c.takeId)),
      );
      s.future = s.future.slice(broken.lastIndexOf(true) + 1);
    },
  },
});

export const theaterDocumentActions = theaterDocumentSlice.actions;
export const theaterDocumentReducer = theaterDocumentSlice.reducer;
