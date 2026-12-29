/**
 * The flow of recording a scene: which state the person is in, which event
 * leads where, and what each step does to the takes. The flow and the takes
 * change in one step, so there is no moment in which a recorded take belongs
 * to neither. A step that is not possible is refused with a reason and
 * changes nothing; it never throws.
 *
 * @see theater-session-slice.ts.md
 */

import { createAction, isAnyOf, type UnknownAction } from "@reduxjs/toolkit";
import {
  freeFrom,
  hasActor,
  isRecordable,
  keptTakes,
  lastDropped,
  reachesPast,
  SAME_MOMENT_S,
  SHORTEST_TAKE_S,
  theaterDocumentActions,
  theaterDocumentReducer,
  type Joint,
  type NewTake,
  type TheaterDocumentState,
  type TheaterScene,
} from "../theater-document";
import { runFor } from "./script-acting";
import { spokenOf } from "./script-take";
import { reduce, type ScriptAction, type ScriptRun } from "./script-turns";
import { endOf } from "./timeline";
import type { VoiceSpan } from "./voice-span";

export type FlowState =
  | "not-in-ar"
  | "placing"
  | "choosing"
  | "ready"
  | "retake"
  | "countdown"
  | "recording"
  | "recovering"
  | "reviewing"
  | "saving"
  | "kept"
  | "takes"
  | "exporting"
  | "exported";

/** What the person or the clock does to the text; a take begins and ends it. */
export type RunAction = Exclude<
  ScriptAction,
  { readonly type: "start" | "end" | "pause" | "resume" }
>;

/** What happens. `headS` is where the play head is, seconds in the scene;
 *  `recordedS` is how long the recording had run. */
export type FlowEvent =
  // The phone.
  | { readonly type: "enter ar" }
  | {
      readonly type: "ar ended" | "mic closed";
      readonly recordedS: number;
      readonly voice?: VoiceSpan | null;
    }
  | { readonly type: "mic opened" }
  | { readonly type: "place" }
  /** Another place is looked for, for a stage on which something stands. */
  | { readonly type: "move stage" }
  // One take.
  | {
      readonly type: "choose";
      readonly actorId: string;
      readonly headS: number;
    }
  | { readonly type: "record"; readonly headS: number }
  /** `joint` ties the new take to the one it goes on from. `isLed`: its
   *  figure is led like a puppet. */
  | {
      readonly type: "countdown end";
      readonly takeId: string;
      readonly joint?: Joint;
      readonly isLed?: true;
    }
  /** `voice`: where the voice of the own line at hand lies, for a take that is
   *  acted with the text. */
  | {
      readonly type: "stop" | "interrupt";
      readonly recordedS: number;
      readonly voice?: VoiceSpan | null;
    }
  | { readonly type: "timeout"; readonly recordedS: number }
  | { readonly type: "recover" }
  | { readonly type: "discard" }
  | { readonly type: "keep" }
  | { readonly type: "next" }
  // All takes.
  | { readonly type: "open" }
  | { readonly type: "select"; readonly takeId: string }
  | { readonly type: "delete" }
  | { readonly type: "retake" }
  /** Goes on from the picked take at `headS`. */
  | { readonly type: "continue"; readonly headS: number }
  /** The recording of the picked take, which is `recordedS` long, is seen
   *  up to its end again. */
  | { readonly type: "bring rest"; readonly recordedS: number }
  | { readonly type: "undo" }
  | { readonly type: "redo" }
  /** Looks at the takes in the bin again, the last one first. */
  | { readonly type: "open bin" }
  | { readonly type: "export" }
  /** `pick`: only lets go of the take that is picked. */
  | { readonly type: "back"; readonly pick?: true }
  /** An answer: `takeId` is the take that was saved, `null` the export.
   *  `asActed`: the take was acted where its actor had been put. */
  | {
      readonly type: "done";
      readonly takeId: string | null;
      readonly asActed?: boolean;
    }
  | { readonly type: "failed"; readonly takeId: string | null };

interface TheaterSession {
  readonly state: FlowState;
  /** Who is played. */
  readonly actorId: string | null;
  /** The take that is being made again; always one of the scene. */
  readonly againId: string | null;
  /** The take the next one goes on from; always one of the scene. */
  readonly continuesId: string | null;
  /** How the take that is recorded is joined to that one. */
  readonly joint: Joint | null;
  /** The take that was tapped, in `takes`. */
  readonly pickedId: string | null;
  /** Where the next take or the one that is looked at starts, seconds in the
   *  scene. The page moves the play head there after `choose`, `discard`,
   *  `retake`, `continue`, `done` of a take, and when `reviewing` or `recording` begins;
   *  after every other step the play head stays where it is. */
  readonly headS: number;
  /** The take that is being recorded. */
  readonly takeId: string | null;
  readonly stagePlaced: boolean;
  /** Where the person was when they began to look for another place for the
   *  stage; `null` while they do not. */
  readonly movesFrom: FlowState | null;
  readonly micOpen: boolean;
  /** Files of takes are being deleted: none may come back meanwhile. */
  readonly isPurging: boolean;
  /** How far the text is, from the count on; not there for a take that is
   *  improvised. */
  readonly script?: ScriptRun;
  /** The figure of the take that is recorded is led; not there for any other. */
  readonly isLed?: true;
}

export interface TheaterState {
  readonly document: TheaterDocumentState;
  readonly session: TheaterSession;
}

/** What a step gives: the new state, or why there is none. */
type Outcome = TheaterState | string;
type Step = (s: TheaterState) => Outcome;
type EventOf<T extends FlowEvent["type"]> = Extract<
  FlowEvent,
  { readonly type: T }
>;
type Steps = {
  readonly [T in FlowEvent["type"]]?: (
    s: TheaterState,
    event: EventOf<T>,
  ) => Outcome;
} & {
  /** A `back` that only lets go of the picked take. */
  readonly "let go"?: Step;
};

const DEAF = "the microphone is not open";

const { takeRecorded, takeKept, takeDropped, takeBroughtBack, takeDeleted } =
  theaterDocumentActions;

// ---- parts of steps ----

/** `s` in the state `state`. Only `takes` has a picked take. A take that an
 *  undo or a delete took out of the scene is not made again: a purge could
 *  remove it, and the next take would name one that no longer exists. Nor is
 *  somebody played who was taken out of the scene. */
function go(
  s: TheaterState,
  state: FlowState,
  change: Partial<TheaterSession> = {},
): TheaterState {
  const { script: _over, isLed: _was, ...was } = s.session;
  const session = { ...was, pickedId: null, ...change, state };
  const ifThere = (takeId: string | null): string | null =>
    keptTakes(s.document.scene).some((take) => take.takeId === takeId)
      ? takeId
      : null;
  const { scene } = s.document;
  const isThere = hasActor(scene, session.actorId ?? "");
  return {
    ...s,
    session: {
      ...session,
      actorId: isThere ? session.actorId : null,
      againId: ifThere(session.againId),
      continuesId: ifThere(session.continuesId),
      pickedId: ifThere(session.pickedId),
    },
  };
}

/** `continuesId`, unless that take is not in the scene or `headS` is neither
 *  in it nor at its end. */
export function goesOnFrom(
  scene: TheaterScene,
  continuesId: string | null | undefined,
  headS: number,
): string | null {
  const older = keptTakes(scene).find((take) => take.takeId === continuesId);
  if (older === undefined || !reachesPast(older, headS)) return null;
  return headS <= endOf(older) + SAME_MOMENT_S ? older.takeId : null;
}

/** `s` with its document changed, or `refusal` when it does not allow that. */
function edit(
  s: TheaterState,
  action: UnknownAction,
  refusal: string,
  then: (s: TheaterState) => TheaterState,
): Outcome {
  const document = theaterDocumentReducer(s.document, action);
  return document === s.document ? refusal : then({ ...s, document });
}

/** Looks at the waiting take, as its actor. */
const look =
  (state: "reviewing" | "recovering") =>
  (s: TheaterState): TheaterState => {
    const { draft } = s.document;
    const { actorId, againId, startS, continuesId = null } = draft!;
    const was = { actorId, againId, continuesId, headS: startS };
    return go(s, state, { ...was, takeId: null, joint: null });
  };

/** How a take ends. */
interface Ending {
  readonly recordedS: number;
  readonly voice?: VoiceSpan | null;
}

/** What of a take that was acted with the text plays, and which lines are in
 *  it; nothing when no own line was said. */
function spokenIn(
  run: ScriptRun | undefined,
  end: ScriptAction,
): Partial<NewTake> {
  if (run === undefined) return {};
  const { lines, fromS, rests, lengthS } = spokenOf(reduce(run, end));
  if (lines.length === 0) return {};
  return {
    ...{ lines, lengthS: Math.max(SHORTEST_TAKE_S, lengthS) },
    ...(fromS > 0 && { fromS }),
    ...(rests.length > 0 && { pauses: rests }),
  };
}

/** The recording ends. Whatever length it had, a take comes of it. */
const endTake =
  (then: (s: TheaterState) => TheaterState, ofLine: "half" | "none" = "half") =>
  (s: TheaterState, { recordedS, voice = null }: Ending): Outcome => {
    const isKnown = ofLine === "half" && Number.isFinite(recordedS);
    return edit(
      s,
      takeRecorded({
        ...liveTake(s.session),
        // Nothing of it rests, and it plays from its first second on.
        lengthS: Number.isFinite(recordedS)
          ? Math.max(SHORTEST_TAKE_S, recordedS)
          : SHORTEST_TAKE_S,
        ...spokenIn(s.session.script, {
          type: "end",
          ...(isKnown && { now: recordedS, voice }),
        }),
      }),
      "the take was not taken",
      then,
    );
  };

/** The take that runs, as if it ended now. */
const liveTake = ({
  takeId,
  actorId,
  againId,
  continuesId,
  joint,
  headS,
  isLed,
}: TheaterSession): NewTake => ({
  takeId: takeId ?? "",
  actorId: actorId ?? "",
  startS: headS,
  lengthS: SHORTEST_TAKE_S,
  againId,
  ...(continuesId !== null && { continuesId }),
  ...(joint !== null && { joint }),
  ...(isLed && { isLed }),
});

/** Back to where the next take begins, the same take again if there is one. */
const rest: Step = (s) => {
  const { actorId, againId } = s.session;
  if (actorId === null) return "nobody is chosen";
  const again =
    againId !== null || lastDropped(s.document.scene, actorId) !== undefined;
  return go(s, again ? "retake" : "ready");
};

/** To another try, or to where somebody is chosen when whose take it was had
 *  been taken out of the scene. */
const drop: Step = (s) =>
  edit(s, takeDropped(), "no take waits", (next) => {
    const isThere = hasActor(next.document.scene, s.session.actorId ?? "");
    return go(next, isThere ? "retake" : "choosing");
  });

const bringBack: Step = (s) =>
  edit(s, takeBroughtBack(), "no take was dropped", (next) =>
    look("reviewing")(next),
  );

/** From here on `bringBack` leads through the whole bin. */
const openBin: Step = (s) => {
  const { binOffered } = theaterDocumentActions;
  const document = theaterDocumentReducer(s.document, binOffered());
  return bringBack({ ...s, document });
};

const choose: Steps["choose"] = (s, { actorId, headS }) => {
  const { scene } = s.document;
  if (!hasActor(scene, actorId)) return "nobody has this name";
  const from = Number.isFinite(headS) ? Math.max(0, headS) : 0;
  return go(s, "ready", {
    actorId,
    againId: null,
    continuesId: null,
    headS: freeFrom(scene, actorId, from),
  });
};

/** Where a take of the one who is at hand begins with the play head at
 *  `headS`, and what it goes on from. Its files say the same from the first
 *  second on, so both ask here. */
export function takeFrom(
  { document: { scene }, session }: TheaterState,
  headS: number,
): Pick<TheaterSession, "headS" | "continuesId" | "script"> {
  const script = runFor(scene, session.actorId);
  // A text is acted from its first line on.
  if (script !== null) return { headS: 0, continuesId: null, script };
  // The play head may have been moved since.
  return {
    headS: Math.max(0, headS),
    continuesId: goesOnFrom(scene, session.continuesId, headS),
  };
}

const record: Steps["record"] = (s, { headS }) => {
  if (!s.session.micOpen) return DEAF;
  if (!Number.isFinite(headS)) return "the play head is nowhere";
  return go(s, "countdown", takeFrom(s, headS));
};

const beginTake: Steps["countdown end"] = (
  s,
  { takeId, joint = null, isLed },
) => {
  if (!s.session.stagePlaced) return "the stage is not placed";
  if (!s.session.micOpen) return DEAF;
  const { script } = s.session;
  const recording = go(s, "recording", {
    ...{ takeId, joint },
    ...(isLed && { isLed }),
    ...(script && { script: reduce(script, { type: "start", now: 0 }) }),
  });
  // Asked now, for after the take it would be too late.
  return isRecordable(s.document, liveTake(recording.session))
    ? recording
    : "a take with this id cannot be recorded";
};

const moveStage: Step = (s) =>
  keptTakes(s.document.scene).length > 0
    ? go(s, "placing", { movesFrom: s.session.state })
    : "nothing stands on the stage";

/** There is a stage again, or still: the person is where they were. */
const moved: Step = (s) => {
  const { movesFrom } = s.session;
  if (movesFrom === null) return "there is no stage to go back to";
  const back = go(s, movesFrom, { movesFrom: null });
  return s.document.draft === null ? back : look("recovering")(back);
};

const place: Step = (s) => {
  if (s.session.movesFrom !== null) return moved(s);
  const placed = go(s, "choosing", {
    stagePlaced: true,
    actorId: null,
    againId: null,
    continuesId: null,
    headS: 0,
  });
  if (s.document.draft !== null) return look("recovering")(placed);
  const hasTakes = keptTakes(s.document.scene).length > 0;
  return hasTakes ? go(placed, "takes") : placed;
};

/** Closes the takes. While nobody is chosen and the scene has none the stage
 *  may still move. */
const leaveChoosing: Step = (s) => {
  if (s.session.actorId !== null) return rest(s);
  if (keptTakes(s.document.scene).length > 0) return go(s, "takes");
  return go(s, "placing", { stagePlaced: false });
};

const select: Steps["select"] = (s, { takeId }) =>
  keptTakes(s.document.scene).some((take) => take.takeId === takeId)
    ? go(s, "takes", { pickedId: takeId })
    : "this take is not in the scene";

const pickedTake = ({ document, session }: TheaterState) =>
  keptTakes(document.scene).find((take) => take.takeId === session.pickedId);

const retakePicked: Step = (s) => {
  const take = pickedTake(s);
  if (take === undefined) return "no take is picked";
  const { actorId, takeId, startS, continuesId = null } = take;
  const again = { actorId, againId: takeId, continuesId, headS: startS };
  return go(s, "retake", again);
};

const continuePicked: Steps["continue"] = (s, { headS }) => {
  const take = pickedTake(s);
  if (take === undefined) return "no take is picked";
  const { actorId, takeId } = take;
  const continuesId = goesOnFrom(s.document.scene, takeId, headS);
  if (continuesId === null) return "the play head is not in the picked take";
  return go(s, "ready", { actorId, againId: null, continuesId, headS });
};

const bringRest: Steps["bring rest"] = (s, { recordedS }) => {
  const { restBrought } = theaterDocumentActions;
  const takeId = s.session.pickedId ?? "";
  return edit(
    s,
    restBrought({ takeId, recordedS }),
    "the picked take has no rest",
    (next) => go(next, "takes"),
  );
};

const deletePicked: Step = (s) => {
  const takeId = s.session.pickedId ?? "";
  return edit(s, takeDeleted({ takeId }), "no take is picked", (next) =>
    go(next, "takes"),
  );
};

const history =
  (kind: "undone" | "redone", to: FlowState = "takes"): Step =>
  (s) =>
    edit(s, theaterDocumentActions[kind](), "there is no such step", (next) =>
      go(next, to),
    );

interface Answer {
  readonly takeId: string | null;
  readonly asActed?: boolean;
}

/** Only the answer about the waiting take counts: a late one of an export
 *  would otherwise keep a take whose files are not written yet. */
const saved =
  (then: (s: TheaterState, answer: Answer) => Outcome) =>
  (s: TheaterState, answer: Answer): Outcome =>
    answer.takeId !== null && answer.takeId === s.document.draft?.takeId
      ? then(s, answer)
      : "this answer is about something else";

const exported =
  (state: "exported" | "takes") =>
  (s: TheaterState, { takeId }: Answer): Outcome =>
    takeId === null ? go(s, state) : "this answer is about something else";

const keepSaved = (
  s: TheaterState,
  { takeId, asActed = false }: Answer,
): Outcome =>
  edit(
    s,
    takeKept({ takeId: takeId ?? "", asActed }),
    "no take waits",
    (next) => go(next, "kept", { againId: null, continuesId: null }),
  );

/** What was to be made again is chosen anew: the scene may be another one. */
const leaveAr = (s: TheaterState): TheaterState =>
  go(s, "not-in-ar", {
    stagePlaced: false,
    movesFrom: null,
    takeId: null,
    againId: null,
    continuesId: null,
    joint: null,
  });

const setMic =
  (micOpen: boolean) =>
  (s: TheaterState): TheaterState => ({
    ...s,
    session: { ...s.session, micOpen },
  });
const closeMic = setMic(false);

// ---- the table ----

/** What can happen in every state in AR. */
const ANYWHERE: Steps = { "ar ended": leaveAr };

const CHOOSING: Steps = {
  choose,
  select,
  undo: history("undone"),
  redo: history("redone"),
  "open bin": openBin,
  "move stage": moveStage,
};
const READY: Steps = {
  record,
  undo: bringBack,
  open: (s) => go(s, "takes"),
};

const STEPS: Readonly<Record<FlowState, Steps>> = {
  "not-in-ar": {
    "enter ar": (s) => go(s, "placing"),
    "ar ended": () => "AR is over",
    undo: history("undone", "not-in-ar"),
    redo: history("redone", "not-in-ar"),
  },
  placing: { place, back: moved },
  choosing: { ...CHOOSING, back: leaveChoosing },
  ready: READY,
  retake: READY,
  countdown: {
    "countdown end": beginTake,
    back: rest,
    interrupt: rest,
    "mic closed": (s) => rest(closeMic(s)),
  },
  recording: {
    stop: endTake(look("reviewing")),
    // The last line that was over is the last one that counts.
    timeout: endTake(look("reviewing"), "none"),
    interrupt: endTake(look("recovering")),
    "ar ended": endTake(leaveAr),
    "mic closed": endTake((s) => look("recovering")(closeMic(s))),
  },
  recovering: {
    recover: look("reviewing"),
    discard: drop,
    undo: bringBack,
  },
  reviewing: {
    keep: (s) => go(s, "saving"),
    retake: drop,
    undo: bringBack,
  },
  saving: {
    done: saved(keepSaved),
    failed: saved(look("reviewing")),
  },
  kept: { next: (s) => go(s, "choosing"), open: (s) => go(s, "takes") },
  takes: {
    ...CHOOSING,
    back: rest,
    "let go": (s) =>
      s.session.pickedId === null ? "no take is picked" : go(s, "takes"),
    retake: retakePicked,
    continue: continuePicked,
    "bring rest": bringRest,
    delete: deletePicked,
    export: (s) =>
      keptTakes(s.document.scene).length > 0
        ? go(s, "exporting")
        : "the scene has no take",
  },
  exporting: { done: exported("exported"), failed: exported("takes") },
  exported: { back: (s) => go(s, "takes") },
};

/** What may bring back a take whose files are being deleted. */
const BRINGS_BACK: readonly FlowEvent["type"][] = ["undo", "redo", "open bin"];

/** Facts that lead nowhere by themselves, but where a take needs a voice. */
const FACTS: Steps = { "mic opened": setMic(true), "mic closed": closeMic };

/**
 * `event` in `s`: the new state, or `s` itself and the reason why the event
 * leads nowhere, for the log. Never throws.
 */
export function stepTheater(
  s: TheaterState,
  event: FlowEvent,
): { readonly state: TheaterState; readonly refusal: string | null } {
  const { state, isPurging } = s.session;
  if (isPurging && BRINGS_BACK.includes(event.type)) {
    return { state: s, refusal: "takes are being deleted" };
  }
  const steps = { ...FACTS, ...ANYWHERE, ...STEPS[state] };
  const isLetGo = event.type === "back" && event.pick === true;
  const step = steps[isLetGo ? "let go" : event.type] as
    ((s: TheaterState, event: FlowEvent) => Outcome) | undefined;
  const outcome = step?.(s, event) ?? `not possible in "${state}"`;
  return typeof outcome === "string"
    ? { state: s, refusal: outcome }
    : { state: outcome, refusal: null };
}

/** One event of the flow. A refused one changes nothing. */
export const theaterStepped = createAction<FlowEvent>("theater/stepped");

/** What happens in the text while it is acted; `now` is the second of the
 *  recording. It leads to no other state of the flow, and changes nothing
 *  where no text is acted. */
export const scriptStepped = createAction<RunAction>("theater/scriptStepped");

/** The files of takes are about to be deleted. Until `takesPurged`, which has
 *  to follow whatever came of it, no take comes back by an undo or a redo. */
export const purgeBegun = createAction("theater/purgeBegun");

const initialState: TheaterState = {
  document: theaterDocumentReducer(undefined, { type: "" }),
  session: {
    state: "not-in-ar",
    actorId: null,
    againId: null,
    continuesId: null,
    joint: null,
    pickedId: null,
    headS: 0,
    takeId: null,
    stagePlaced: false,
    movesFrom: null,
    micOpen: false,
    isPurging: false,
  },
};

const purging = (s: TheaterState, isPurging: boolean): TheaterState =>
  s.session.isPurging === isPurging
    ? s
    : { ...s, session: { ...s.session, isPurging } };

/** Where nothing is recorded and no take is looked at: one that was cut off can
 *  be offered at once. `retake` is where a discarded one leads. */
const MAY_OFFER: readonly FlowState[] = ["choosing", "kept", "takes", "retake"];

/** Where nobody acts and nothing waits: a figure can be put elsewhere. */
const MAY_PIN: readonly FlowState[] = ["choosing", "kept", "takes"];

/** Where speeches can be moved and cropped: there, and while a take waits,
 *  which moves along. */
export const MAY_EDIT: readonly FlowState[] = [
  ...MAY_PIN,
  "recovering",
  "reviewing",
];

/** Where somebody is chosen and nothing is recorded yet. */
const MAY_MATCH: readonly FlowState[] = ["ready", "retake"];

const { linesMatched } = theaterDocumentActions;
const { sceneOpened, sceneDeleted, sceneLeft, sceneNamed, takesPurged } =
  theaterDocumentActions;
const { pinSet, pinRemoved, baseSet, settingsSet, settingsWithdrawn } =
  theaterDocumentActions;
const { speechMoved, speechCropped, pausesTidied } = theaterDocumentActions;
const { actorAdded, actorRemoved, actorRenamed, actorRecast, figureChanged } =
  theaterDocumentActions;
const { textSet, textTyped } = theaterDocumentActions;
const { castEmptied, castLeft } = theaterDocumentActions;

const isSpeechEdit = isAnyOf(speechMoved, speechCropped, pausesTidied);

const isCasting = isAnyOf(
  actorAdded,
  actorRemoved,
  actorRenamed,
  actorRecast,
  figureChanged,
  textSet,
  textTyped,
);

/** Whether who plays, and what they say, can be changed now. */
export const mayCast = ({
  session: { state, isPurging },
}: Pick<TheaterState, "session">): boolean =>
  (state === "not-in-ar" || MAY_PIN.includes(state)) && !isPurging;

/** Whether the document may take `action` from outside the flow now. */
function isTimely(s: TheaterState, action: UnknownAction): boolean {
  const { session } = s;
  const { state, isPurging, stagePlaced } = session;
  const isStart = state === "not-in-ar" || state === "placing";
  const sets = [pinSet, pinRemoved, baseSet, settingsSet];
  if (sets.some((one) => one.match(action))) {
    return MAY_PIN.includes(state) && !isPurging;
  }
  if (isCasting(action)) return mayCast(s);
  if (linesMatched.match(action)) return MAY_MATCH.includes(state);
  if (isSpeechEdit(action)) return MAY_EDIT.includes(state) && !isPurging;
  if (sceneOpened.match(action)) return isStart && !stagePlaced;
  if ([sceneNamed, castEmptied, castLeft].some((one) => one.match(action))) {
    return state === "not-in-ar";
  }
  if (takeRecorded.match(action)) return isStart || MAY_OFFER.includes(state);
  // What failed is known late: whatever is done by then, it is no use.
  return settingsWithdrawn.match(action) || takesPurged.match(action);
}

function act(s: TheaterState, action: RunAction): TheaterState {
  const { state, script } = s.session;
  if (state !== "recording" || script === undefined) return s;
  const next = reduce(script, action);
  return next === script
    ? s
    : { ...s, session: { ...s.session, script: next } };
}

/**
 * The flow and the document. From outside the flow the document takes only a
 * scene, before the stage is placed, an interrupted take, there or where
 * nobody is busy with another, pins and settings where nobody is, moved and
 * cropped speeches there and where a take waits, at any time
 * that a setting could not be carried out or files are gone, outside of AR
 * a name, an empty stage for a new play, and that its scene was deleted or
 * left, and who plays and the text both there and where nobody is busy.
 */
export function theaterReducer(
  s: TheaterState = initialState,
  action: UnknownAction,
): TheaterState {
  if (theaterStepped.match(action)) return stepTheater(s, action.payload).state;
  if (scriptStepped.match(action)) return act(s, action.payload);
  if (purgeBegun.match(action)) return purging(s, true);
  const { state } = s.session;
  if (sceneDeleted.match(action) || sceneLeft.match(action))
    return state === "not-in-ar" ? initialState : s;
  const document = isTimely(s, action)
    ? theaterDocumentReducer(s.document, action)
    : s.document;
  const next = document === s.document ? s : { ...s, document };
  if (takesPurged.match(action)) return purging(next, false);
  if (isCasting(action) && next !== s) {
    return go(next, state, { pickedId: s.session.pickedId });
  }
  if (isSpeechEdit(action) && next !== s && next.document.draft) {
    // Another one for this take begins where it is now.
    const headS = next.document.draft.startS;
    return { ...next, session: { ...next.session, headS } };
  }
  const isOffer = takeRecorded.match(action) && MAY_OFFER.includes(state);
  return isOffer && next !== s ? look("recovering")(next) : next;
}
