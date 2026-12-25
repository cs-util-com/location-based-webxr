/**
 * What the theater page says and offers in each state: one main thing to do,
 * and beside it only what belongs to the moment.
 *
 * Sidecar: `page-view.ts.md`.
 */

import {
  binnedTakes,
  binToOffer,
  cutBy,
  keptTakes,
  lastDropped,
  SAME_MOMENT_S,
  takesReplacedBy,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import { characterOf, isOffered } from "./characters";
import { pinsOf } from "./pin-edit";
import {
  canTouch,
  hintOf,
  nameOf,
  nameTapOf,
  OPEN,
  selectedOf,
  sheetOf,
} from "./pin-view";
import { isCarried } from "./figure-place";
import type { Deletes, PageRootState, TakeStatus } from "./page-slice";
import { LONGEST_TAKE_S } from "./take-maker";
import { goesOnFrom, type FlowState } from "./theater-session-slice";
import { clock, endOf } from "./timeline";
import type { StripModel } from "./timeline-strip";

/** What a tap on a button of the dock asks for. */
export type ActId =
  | "place"
  | "move stage"
  | "record"
  | "bring back"
  | "watch"
  | "discard"
  | "keep"
  | "retake"
  | "next"
  | "retake picked"
  | "delete"
  | "continue"
  | "bring rest"
  | "undo"
  | "redo"
  | "open bin"
  | "export"
  | "open and export"
  | "done"
  | "let go"
  | "open sheet";

export interface Act {
  readonly id: ActId;
  readonly label: string;
  readonly look: "" | "main" | "main record";
  readonly isBusy: boolean;
  readonly isDisabled: boolean;
}

interface DockView {
  readonly text: string;
  /** It says that something went wrong. */
  readonly isBad: boolean;
  readonly acts: readonly Act[];
}

const act = (id: ActId, label: string, more: Partial<Act> = {}): Act => ({
  id,
  label,
  look: "",
  isBusy: false,
  isDisabled: false,
  ...more,
});
const main = (id: ActId, label: string, more: Partial<Act> = {}): Act =>
  act(id, label, { look: "main", ...more });
const busy = (id: ActId, label: string): Act =>
  main(id, label, { isBusy: true, isDisabled: true });

const inWords = new Intl.ListFormat("en");

/** `null` where nothing is known, as for a take nobody looked at yet. */
const statusOf = (
  { page }: PageRootState,
  takeId: string | undefined,
): TakeStatus | null => page.takes[takeId ?? ""] ?? null;

/** Statuses of a take of which nothing is seen or heard. */
const NOT_THERE: readonly (TakeStatus | null)[] = ["missing", "voiceless"];

/** Every take that still waits for a decision. */
const undecided = ({ theater, page }: PageRootState): number =>
  page.waiting.length + (theater.document.draft === null ? 0 : 1);

const spanOf = (take: NewTake): string =>
  `${clock(take.startS)} to ${clock(endOf(take))}`;

/** Offers the take that was dropped last, unless it holds no voice. While
 *  another one waits, one of which nothing is seen or heard only stands in the
 *  row with others: asking again leads past it. */
function bringBack(s: PageRootState): Act[] {
  const { scene, draft } = s.theater.document;
  if (draft !== null) {
    const isThere = scene.takes.some(
      (t) =>
        t.status === "dropped" && !NOT_THERE.includes(statusOf(s, t.takeId)),
    );
    return isThere ? [act("bring back", "Bring back an earlier take")] : [];
  }
  const last = lastDropped(scene);
  if (last === undefined || statusOf(s, last.takeId) === "voiceless") return [];
  const name = nameOf(scene, last.actorId);
  return [act("bring back", `Bring back the ${name}'s take`)];
}

/** Offers what is in the bin and no undo or redo leads to. */
function fromBin({ theater }: PageRootState): Act[] {
  if (binToOffer(theater.document).length === 0) return [];
  const isDisabled = theater.session.isPurging;
  return [act("open bin", "Bring back a take", { isDisabled })];
}

/** What was changed last, to be taken back or done again. */
function undoButtons({ theater }: PageRootState): Act[] {
  const { scene, past, future } = theater.document;
  // Meanwhile the flow refuses it.
  const isDisabled = theater.session.isPurging;
  return (
    [
      ["undo", "Undo", past],
      ["redo", "Redo", future],
    ] as const
  ).flatMap(([id, word, steps]) => {
    const step = steps.at(-1);
    if (step === undefined) return [];
    const name = nameOf(scene, step.actorId);
    const kind = step.kind === "rest" ? "the longer take of the" : step.kind;
    return [act(id, `${word} ${kind} ${name}`, { isDisabled })];
  });
}

/** Whom the person has beside them from `headS` on: ", while the King plays". */
function along(s: PageRootState, headS: number): string {
  const { document, session } = s.theater;
  const ids = keptTakes(document.scene)
    .filter((t) => t.actorId !== session.actorId && endOf(t) > headS)
    .filter((t) => !NOT_THERE.includes(statusOf(s, t.takeId)))
    .map((take) => take.actorId);
  const names = [...new Set(ids)].map(
    (actorId) => `the ${nameOf(document.scene, actorId)}`,
  );
  if (names.length === 0) return "";
  return `, while ${inWords.format(names)} play${names.length > 1 ? "" : "s"}`;
}

/** Why a take cannot be kept that has no sound. */
export const VOICELESS =
  "The microphone gave no sound, so this take cannot be kept.";

type View = { readonly text: string; readonly acts: readonly Act[] };

/** Why the take that waits cannot be kept; `null` where it can, or where that
 *  is not known yet. */
function whyLost(s: PageRootState): string | null {
  const { scene, draft } = s.theater.document;
  const status = statusOf(s, draft!.takeId);
  if (status === "voiceless") return VOICELESS;
  return status === "missing"
    ? `The files of the ${nameOf(scene, draft!.actorId)}'s take cannot be read.`
    : null;
}

/** That a figure can be moved, where one is there. */
const moveWords = ({ theater }: PageRootState): string =>
  keptTakes(theater.document.scene).length > 0
    ? " Tap a figure to move it."
    : "";

function readyView(s: PageRootState, headS: number): View {
  const { document, session } = s.theater;
  const { actorId, againId } = session;
  const next = { actorId: actorId ?? "", startS: headS, lengthS: 0.1, againId };
  const isAgain = takesReplacedBy(document.scene, next).length > 0;
  const name = nameOf(document.scene, actorId);
  const isOn = goesOnFrom(document.scene, session.continuesId, headS) !== null;
  const from = isOn ? `The ${name} goes on from` : "From";
  return {
    text: [
      `${from} ${clock(headS)}${along(s, headS)}.`,
      isOn
        ? " The old take stays as it is until you keep the new one."
        : isAgain
          ? " The old take stays until you keep the new one."
          : "",
      canTouch(s) ? moveWords(s) : "",
    ].join(""),
    acts: [
      s.page.busy === "microphone"
        ? busy("record", "Opening the microphone")
        : main("record", `Record the ${name}`, { look: "main record" }),
      ...(s.page.busy === null ? bringBack(s) : []),
    ],
  };
}

/** What keeping the take that waits does to the others; empty for nothing. */
function changeWords(scene: TheaterScene, draft: NewTake): string {
  const gone = takesReplacedBy(scene, draft);
  const cut = cutBy(scene, draft);
  const { continuesId, startS, againId } = draft;
  if (cut === null && goesOnFrom(scene, continuesId, startS) === null) {
    if (gone.length === 0) return "";
    return `It replaces ${gone.length === 1 ? "the old one" : `${gone.length} old ones`}.`;
  }
  const hasRest = cut !== null && cut.from > cut.to + SAME_MOMENT_S;
  const later = gone.filter((take) => take.takeId !== againId).length;
  const parts = [
    hasRest ? "the rest of the take before it" : "",
    later < gone.length ? "the old one" : "",
    later > 0 ? count(later, "later take", "later takes") : "",
  ].filter(Boolean);
  const replaces =
    parts.length > 0 ? ` and replaces ${inWords.format(parts)}` : "";
  return `It goes on from ${clock(startS)}${replaces}.`;
}

function reviewView(s: PageRootState): View {
  const { scene, draft } = s.theater.document;
  const name = nameOf(scene, draft!.actorId);
  const { takeId } = draft!;
  const again = act("retake", "Retake");
  const lost = whyLost(s);
  if (lost !== null) {
    return {
      text: lost,
      acts: [{ ...again, look: "main" }, ...bringBack(s)],
    };
  }
  const parts = [
    `The ${name}'s take, ${clock(draft!.lengthS)}. Not kept yet.`,
    statusOf(s, takeId) === "mute" ? "Its voice cannot be played here." : "",
    s.page.silent.includes(takeId)
      ? "The microphone was silent for at least part of the take."
      : "",
    s.page.onFloor === takeId
      ? `No surface was seen below the ${name}, so it stands on the floor.`
      : "",
    changeWords(scene, draft!),
    "Step back to see it.",
  ];
  return {
    text: parts.filter(Boolean).join(" "),
    acts: [main("keep", "Keep"), again, ...bringBack(s)],
  };
}

function recoveringView(s: PageRootState): View {
  const { scene, draft } = s.theater.document;
  const name = nameOf(scene, draft!.actorId);
  const length = clock(draft!.lengthS);
  // One that was cut off just now says why; any other is from before.
  const reason = s.page.isCutOff ? s.page.reason : null;
  const lost = whyLost(s);
  if (lost !== null) {
    return {
      text: reason === null ? lost : `${reason} ${lost}`,
      acts: [main("discard", "Discard"), ...bringBack(s)],
    };
  }
  return {
    text:
      reason === null
        ? `The ${name}'s take of ${length} waits for your decision.`
        : `${reason} The ${name}'s take is safe up to there: ${length}.`,
    acts: [
      main("watch", "Watch it"),
      act("discard", "Discard"),
      ...bringBack(s),
    ],
  };
}

/** What the recording of `take` holds behind its end, in words; empty when it
 *  is whole, or not read yet. */
function restWords({ theater, page }: PageRootState, take: NewTake): string {
  const { takeId, actorId, startS } = take;
  const lengthS = page.lengths[takeId] ?? 0;
  if (lengthS <= take.lengthS + SAME_MOMENT_S) return "";
  const whole = { actorId, startS, lengthS, againId: null };
  const n = takesReplacedBy(theater.document.scene, whole).length - 1;
  const until = `It was recorded up to ${clock(startS + lengthS)}.`;
  return n === 0
    ? until
    : `${until} Its rest would replace ${count(n, "other take", "other takes")}.`;
}

function pickedView(s: PageRootState, picked: NewTake, headS: number): View {
  const { scene } = s.theater.document;
  const name = `The ${nameOf(scene, picked.actorId)}'s take, ${spanOf(picked)}`;
  const isMissing = statusOf(s, picked.takeId) === "missing";
  if (isMissing) {
    return {
      text: `${name}: its files cannot be read on this phone. Record it again.`,
      acts: [main("retake picked", "Retake"), act("delete", "Delete")],
    };
  }
  const isIn = goesOnFrom(scene, picked.takeId, headS) !== null;
  const rest = restWords(s, picked);
  const parts = [
    `${name}.`,
    rest,
    isIn
      ? `A new one goes on from ${clock(headS)}.`
      : "Move the line into it to go on from there.",
    `Tap the ${nameOf(scene, picked.actorId)} to move it.`,
  ];
  // Always the same buttons in the same places: the line moves meanwhile.
  const look = (isMain: boolean) => ({ look: isMain ? "main" : "" }) as const;
  return {
    text: parts.filter(Boolean).join(" "),
    acts: [
      act("continue", "Continue here", {
        ...look(isIn),
        isDisabled: !isIn,
      }),
      act("retake picked", "Retake", look(!isIn)),
      act("delete", "Delete"),
      ...(rest === "" ? [] : [act("bring rest", "Bring back the rest")]),
    ],
  };
}

function takesView(s: PageRootState, headS: number): View {
  const { scene } = s.theater.document;
  const takes = keptTakes(scene);
  const { pickedId } = s.theater.session;
  const picked = takes.find((take) => take.takeId === pickedId);
  if (picked !== undefined) return pickedView(s, picked, headS);
  return takes.length === 0
    ? {
        text: "No takes. Tap a name to play it.",
        acts: [...undoButtons(s), ...fromBin(s)],
      }
    : {
        text: "Tap a figure or its name to move it, a take to change it.",
        acts: [
          main("export", "Export the scene"),
          ...undoButtons(s),
          ...fromBin(s),
        ],
      };
}

/** Whether somebody this page can draw has no take yet. */
const isSomebodyLeft = (scene: TheaterScene): boolean =>
  scene.actors.some(
    ({ actorId, libraryId }) =>
      isOffered(libraryId) &&
      keptTakes(scene).every((take) => take.actorId !== actorId),
  );

const EMPTY: View = { text: "", acts: [] };

const VIEWS: Readonly<
  Record<FlowState, (s: PageRootState, headS: number) => View>
> = {
  "not-in-ar": () => EMPTY,
  placing: ({ page }) => ({
    text: page.hasSurface
      ? "The ring is your stage. All takes share it."
      : "Point the phone at the floor and move it a little.",
    acts: [
      main("place", "Put the stage here", { isDisabled: !page.hasSurface }),
    ],
  }),
  choosing(s) {
    const { document, session } = s.theater;
    if (keptTakes(document.scene).length > 0) {
      return {
        text: "Who do you play next? Tap a name, or a figure to move it.",
        acts: undoButtons(s),
      };
    }
    return {
      text: "Who do you play first? Tap a name.",
      acts: [
        ...(session.actorId === null
          ? [act("move stage", "Move the stage")]
          : []),
        ...undoButtons(s),
        ...fromBin(s),
      ],
    };
  },
  ready: readyView,
  retake: readyView,
  countdown: () => EMPTY,
  recording: () => EMPTY,
  recovering: recoveringView,
  reviewing: reviewView,
  saving: () => ({ text: "", acts: [busy("keep", "Saving the take")] }),
  kept: (s) => {
    const { document, session } = s.theater;
    const saved = `The ${nameOf(document.scene, session.actorId)}'s take is saved.${moveWords(s)}`;
    const another = main(
      "next",
      isSomebodyLeft(document.scene) ? "Next character" : "Another take",
    );
    return s.page.mayBeCleared
      ? {
          text: `${saved} This browser may clear recordings when the phone runs out of room. Export the scene to have a copy.`,
          acts: [another, act("open and export", "Export the scene")],
        }
      : { text: saved, acts: [another] };
  },
  takes: takesView,
  exporting: () => ({ text: "", acts: [busy("export", "Writing the file")] }),
  exported: ({ page }) => ({
    text: `Your scene is saved.\n${page.fileName ?? ""}`,
    acts: [main("done", "Done")],
  }),
};

/** While the figure of `actorId` is put elsewhere by hand. */
const handView = (
  s: PageRootState,
  actorId: string,
  headS: number,
  isPlaying: boolean,
): View => ({
  text: hintOf(s, actorId, headS, isPlaying),
  // The bubble asks something: that is answered first.
  acts:
    s.page.pinAsk === null
      ? [main("let go", "Done"), act("open sheet", "Voice"), ...undoButtons(s)]
      : [],
});

/** The dock at the bottom of the screen in AR, with the play head at `headS`
 *  of the scene. */
export function dockView(
  s: PageRootState,
  headS: number,
  isPlaying = false,
): DockView {
  const { state } = s.theater.session;
  const selectedId = selectedOf(s);
  // The sheet says and offers all there is.
  if (sheetOf(s) !== null) return { ...EMPTY, isBad: false };
  const { text, acts } =
    selectedId === null
      ? VIEWS[state](s, headS)
      : handView(s, selectedId, headS, isPlaying);
  const { reason, isCutOff, note } = s.page;
  // A take that was cut off says why within its own words.
  const isBad = reason !== null && !(isCutOff && state === "recovering");
  // What a finger in the room was told comes before what the state says.
  const said = selectedId === null ? (note ?? text) : text;
  return { text: isBad ? reason : said, isBad, acts };
}

const TAKING: readonly FlowState[] = ["countdown", "recording"];
const STILL: readonly FlowState[] = [
  "saving",
  "exporting",
  "exported",
  "recovering",
];
const CAN_OPEN: readonly FlowState[] = ["ready", "retake", "kept"];

/** The takes that are seen and heard, the one that waits at the end: it
 *  plays with the scene it would be kept in. While a take is made those of the
 *  others: nobody acts beside themselves. */
export function playedTakes(s: PageRootState): readonly NewTake[] {
  const { scene, draft } = s.theater.document;
  const { state, actorId } = s.theater.session;
  if (TAKING.includes(state)) {
    return keptTakes(scene).filter((take) => take.actorId !== actorId);
  }
  const gone = new Set(fading(s).map((take) => take.takeId));
  const kept = cutForNew(s).filter((take) => !gone.has(take.takeId));
  return draft === null ? kept : [...kept, draft];
}

/** The take that is made or waits, as far as it is known. */
function coming({ theater }: PageRootState) {
  const { document, session } = theater;
  if (document.draft !== null) return document.draft;
  if (!TAKING.includes(session.state)) return null;
  const { actorId, againId, continuesId, headS } = session;
  return {
    ...{ actorId: actorId ?? "", startS: headS, lengthS: Infinity, againId },
    ...(continuesId !== null && { continuesId }),
  };
}

/** The takes of the scene, the one that the new take goes on from as short as
 *  that would leave it. */
function cutForNew(s: PageRootState): readonly NewTake[] {
  const { scene } = s.theater.document;
  const kept = keptTakes(scene);
  const next = coming(s);
  const cut = next && cutBy(scene, next);
  if (cut === null) return kept;
  return kept.map((take) =>
    take.takeId === cut.takeId ? { ...take, lengthS: cut.to } : take,
  );
}

/** The takes that the one being made would replace. */
function fading(s: PageRootState): readonly { takeId: string }[] {
  const { document, session } = s.theater;
  const next = coming(s);
  if (next !== null) return takesReplacedBy(document.scene, next);
  return keptTakes(document.scene).filter(
    (take) => take.takeId === session.againId,
  );
}

/** The strip at the bottom edge. */
export function stripModel(s: PageRootState): StripModel {
  const { scene, draft } = s.theater.document;
  const { state, actorId, pickedId, headS } = s.theater.session;
  const isMissing = (take: NewTake): boolean =>
    statusOf(s, take.takeId) === "missing";
  const fades = new Set(fading(s).map((take) => take.takeId));
  const blocks: StripModel["blocks"][number][] = cutForNew(s).map((take) => ({
    take,
    look:
      take.takeId === pickedId
        ? "picked"
        : fades.has(take.takeId)
          ? "fades"
          : "",
    isMissing: isMissing(take),
  }));
  if (draft !== null) {
    blocks.push({ take: draft, look: "draft", isMissing: isMissing(draft) });
  }
  const isOpen = OPEN.includes(state);
  const isBusy = s.page.busy !== null;
  const selectedId = selectedOf(s);
  const isBehind = sheetOf(s) !== null;
  const lanes = scene.actors.flatMap((actor, n) => {
    const isUsed = blocks.some((b) => b.take.actorId === actor.actorId);
    const isNow = actor.actorId === (selectedId ?? actorId);
    const isShown = isUsed || isNow || (isOpen && isOffered(actor.libraryId));
    const { name, actorId: of } = actor;
    const tap = nameTapOf(s, of);
    return isShown ? [{ actorId: of, name, n, isUsed, isNow, tap }] : [];
  });
  const dots = scene.actors.flatMap(({ actorId: of }) =>
    pinsOf(scene, of).map(({ on, n, sceneS }) => ({
      ...{ actorId: of, takeId: on, n, sceneS },
      isPicked: of === selectedId,
    })),
  );
  return {
    look: isBusy ? "still" : isBehind ? "thin" : lookOf(state),
    lanes,
    blocks,
    dots,
    live:
      state === "recording" ? { actorId: actorId ?? "", startS: headS } : null,
    // Nothing to close before somebody is chosen; a take that waits for its
    // decision comes first.
    canOpen: isBehind
      ? false
      : isOpen
        ? actorId !== null
        : !isBusy && CAN_OPEN.includes(state),
  };
}

function lookOf(state: FlowState): StripModel["look"] {
  if (TAKING.includes(state)) return "line";
  if (OPEN.includes(state)) return "open";
  return STILL.includes(state) ? "still" : "thin";
}

// ---- while a take is made ----

/** The end of a take is counted down from here, seconds. */
const ENDING_S = 5;
/** A take begins at the first place the phone knows after the count, and when
 *  those who play along are heard, which may take a second. Longer than this
 *  without one is said. */
const LOST_AFTER_S = 2;

interface TakingView {
  readonly count: { readonly big: string; readonly words: string } | null;
  readonly running: { readonly name: string; readonly time: string } | null;
  /** What a thumb on the lower part of the screen does. */
  readonly thumb: string | null;
}

function countView(
  { name, libraryId }: { readonly name: string; readonly libraryId: string },
  leftS: number,
  isOn: boolean,
): TakingView["count"] {
  if (leftS < -LOST_AFTER_S) {
    const words = "Move the phone a little, so that it finds its place.";
    return { big: "", words };
  }
  const { sizeM } = characterOf(libraryId).size;
  const where = isCarried(sizeM) ? "in front of your phone" : "where you are";
  // It is seen there while the count runs.
  const stands = isOn ? "goes on from where it stands" : `will stand ${where}`;
  return {
    big: String(Math.max(0, Math.ceil(leftS))),
    words: `You are the ${name}. The ${name} ${stands}.`,
  };
}

/** Over the picture of the camera: `leftS` until the take begins, below 0
 *  while it waits for the phone, and `ranS` that it has run. */
export function takingView(
  { theater: { document, session } }: PageRootState,
  leftS: number | null,
  ranS: number,
): TakingView {
  const actor = document.scene.actors.find(
    ({ actorId }) => actorId === session.actorId,
  );
  const { name, libraryId } = actor ?? { name: "", libraryId: "" };
  if (session.state === "countdown") {
    return {
      count: countView(
        { name, libraryId },
        leftS ?? 0,
        session.continuesId !== null,
      ),
      running: null,
      thumb: "Tap to cancel",
    };
  }
  if (session.state !== "recording") {
    return { count: null, running: null, thumb: null };
  }
  const endsIn = LONGEST_TAKE_S - ranS;
  const ending = endsIn <= ENDING_S ? `, ends in ${Math.ceil(endsIn)}` : "";
  return {
    count: null,
    running: { name, time: `${clock(ranS)}${ending}` },
    thumb: "Hold to end",
  };
}

// ---- outside of AR ----

export interface StartButton {
  readonly label: string;
  readonly isBusy: boolean;
  readonly isDisabled: boolean;
}

/** Asks before something is deleted for good. */
interface QuestionView {
  /** What goes. */
  readonly text: string;
  /** What came of the last step: the file, or why it is still there. */
  readonly answer: string;
  readonly isBad: boolean;
  /** Saves first what would go; `null` where the file does not hold it. */
  readonly zip: StartButton | null;
  readonly yes: StartButton;
  readonly no: StartButton;
}

interface StartView {
  readonly text: string;
  readonly isBad: boolean;
  /** `retry`: opens the scene again; `start`: AR. */
  readonly does: "start" | "retry";
  readonly start: StartButton;
  readonly zip: StartButton;
  /** What the zip would hold and what not; empty when there is nothing. */
  readonly zipNote: string;
  /** What can be deleted for good; nothing while one is asked about. */
  readonly deletes: readonly (StartButton & { readonly asks: Deletes })[];
  readonly question: QuestionView | null;
  readonly log: StartButton;
  readonly trouble: Trouble | null;
}

/** What is not on the disk, and the way to write it. */
interface Trouble {
  readonly text: string;
  readonly again: StartButton;
}

const count = (n: number, one: string, many: string): string =>
  n === 1 ? `1 ${one}` : `${n} ${many}`;

function startText(s: PageRootState): string {
  const { scene } = s.page;
  if (scene.is === "opening") return "Opening your scene.";
  if (scene.is === "busy") {
    return "This scene is open in another tab. Close it there and try again.";
  }
  if (scene.is === "failed") return scene.why;
  if (s.page.hasAr === false) {
    return "There is no AR here. Open this page in Chrome on an Android phone.";
  }
  const waiting = undecided(s);
  const kept = keptTakes(s.theater.document.scene).length;
  const unusable = s.page.unusable.length;
  const lines = [
    kept === 0
      ? "Nothing is recorded yet."
      : `The scene has ${count(kept, "take", "takes")}.`,
    waiting === 0
      ? ""
      : `${count(waiting, "take waits", "takes wait")} for your decision.`,
    unusable === 0
      ? ""
      : `${count(unusable, "recording", "recordings")} cannot be read here. The saved file holds what is there.`,
  ];
  return lines.filter(Boolean).join(" ");
}

/** Its button that starts `kind`, and says so while it runs. */
function startButton(
  { page }: PageRootState,
  kind: NonNullable<PageRootState["page"]["busy"]> | null,
  [label, doing]: readonly [label: string, doing: string],
  isUsable = page.scene.is === "open",
): StartButton {
  const isBusy = kind !== null && page.busy === kind;
  return {
    label: isBusy ? doing : label,
    isBusy,
    isDisabled: page.busy !== null || !isUsable,
  };
}

type Part = "kept" | "waiting" | "binned" | "unusable";

const countsOf = (s: PageRootState): Readonly<Record<Part, number>> => {
  const { scene } = s.theater.document;
  return {
    kept: keptTakes(scene).length,
    waiting: undecided(s),
    binned: binnedTakes(scene).length,
    unusable: s.page.unusable.length,
  };
};

const PART_WORDS: Readonly<Record<Part, readonly [string, string, string]>> = {
  kept: ["take", "takes", "of the scene"],
  waiting: ["take", "takes", "you have not decided about"],
  binned: ["take", "takes", "that you dropped, replaced or deleted"],
  unusable: ["recording", "recordings", "that cannot be read here"],
};

/** Those of `parts` that the open scene has, counted; empty for none. */
function partsInWords(s: PageRootState, parts: readonly Part[]): string {
  if (s.page.scene.is !== "open") return "";
  const counts = countsOf(s);
  const there = parts
    .filter((part) => counts[part] > 0)
    .map((part) => {
      const [one, many, which] = PART_WORDS[part];
      return `${count(counts[part], one, many)} ${which}`;
    });
  return inWords.format(there);
}

/** Of how many takes of the scene the recording goes on behind their end, as
 *  far as they were read. */
const cutTakes = ({ theater, page }: PageRootState): number =>
  keptTakes(theater.document.scene).filter(
    ({ takeId, lengthS }) =>
      (page.lengths[takeId] ?? 0) > lengthS + SAME_MOMENT_S,
  ).length;

/** Says of the recordings behind a cut that they are not in `file`; empty
 *  without one. */
function restNote(s: PageRootState, file: string): string {
  const n = cutTakes(s);
  if (n === 0) return "";
  const takes = count(n, "take", "takes");
  return `What was recorded behind the end of ${takes} is not in ${file}.`;
}

/** Says of the takes outside of the bin that they lose what holds them when
 *  it is emptied: the pins of one before them. Empty without any. */
function movedNote({ theater, page }: PageRootState): string {
  const { scene, draft } = theater.document;
  const binned = new Map(binnedTakes(scene).map((take) => [take.takeId, take]));
  const olderOf = ({ continuesId = "" }: NewTake) => binned.get(continuesId);
  const isHeld = (take: NewTake): boolean => {
    const older = olderOf(take);
    // A file may say anything: each has to begin behind the one before it.
    if (older === undefined || older.startS >= take.startS) return false;
    return older.pins !== undefined || isHeld(older);
  };
  const left = [
    ...keptTakes(scene),
    ...page.waiting,
    ...(draft ? [draft] : []),
  ];
  const n = left.filter(isHeld).length;
  if (n === 0) return "";
  const go =
    n === 1
      ? "goes on from there: its figure"
      : "go on from there: their figures";
  return `${count(n, "take", "takes")} ${go} may stand differently afterwards.`;
}

/** What the zip holds. */
const ZIPPED: readonly Part[] = ["kept", "waiting", "unusable"];

/** What the zip of the open scene would hold, in words: whoever hands it on
 *  hands on a voice. */
function zipNote(s: PageRootState): string {
  const held = partsInWords(s, ZIPPED);
  if (held === "") return "";
  const parts = [
    `It holds ${held}, with voice and movement.`,
    "Takes you dropped or replaced are not in it.",
    restNote(s, "it either"),
  ];
  return parts.filter(Boolean).join(" ");
}

/** What can be deleted: the button that asks, what of the scene goes, and
 *  the question about it. */
const DELETES: Readonly<
  Record<
    Deletes,
    {
      readonly label: string;
      readonly parts: readonly Part[];
      /** `what` goes, `n` of them. */
      readonly asks: (what: string, n: number) => string;
    }
  >
> = {
  bin: {
    label: "Empty the bin",
    parts: ["binned"],
    asks: (what, n) =>
      `This deletes ${what}, with voice and movement. The file you can save here does not hold ${n === 1 ? "it" : "them"}.`,
  },
  lost: {
    label: "Delete what cannot be read",
    parts: ["unusable"],
    asks: (what, n) =>
      `This deletes ${what}, with whatever voice and movement is in there. First try to close this page and open it again: it may be able to read ${n === 1 ? "it" : "them"} then.`,
  },
  scene: {
    label: "Delete the scene",
    parts: ["kept", "waiting", "binned", "unusable"],
    asks: (what) =>
      `This deletes the whole scene: ${what}, with voice and movement.`,
  },
};

const deleteButtons = (s: PageRootState): StartView["deletes"] =>
  (["bin", "lost", "scene"] as const)
    .filter((asks) => partsInWords(s, DELETES[asks].parts) !== "")
    .map((asks) => ({
      asks,
      ...startButton(s, null, [DELETES[asks].label, ""]),
    }));

const zipButton = (s: PageRootState): StartButton =>
  startButton(
    s,
    "zip",
    ["Save the recordings", "Writing the file"],
    zipNote(s) !== "",
  );

function questionOf(s: PageRootState, asking: Deletes): QuestionView {
  const { parts, asks } = DELETES[asking];
  const { reason, said } = s.page;
  const counts = countsOf(s);
  const n = parts.reduce((sum, part) => sum + counts[part], 0);
  const hasFile =
    partsInWords(
      s,
      parts.filter((part) => ZIPPED.includes(part)),
    ) !== "";
  const text = [
    asks(partsInWords(s, parts), n),
    hasFile && counts.binned > 0
      ? "The file does not hold the takes that you dropped, replaced or deleted."
      : "",
    hasFile && parts.includes("kept") ? restNote(s, "the file") : "",
    asking === "bin" ? movedNote(s) : "",
    "This cannot be undone.",
  ];
  return {
    text: text.filter(Boolean).join(" "),
    answer: reason ?? said ?? "",
    isBad: reason !== null,
    zip: hasFile ? zipButton(s) : null,
    yes: startButton(s, asking, ["Delete for good", "Deleting"]),
    no: startButton(s, null, ["Keep it", ""]),
  };
}

/** What the last step said, if anything, and how things are. */
function statusText(s: PageRootState, isStuck: boolean): string {
  const { asking, reason, said } = s.page;
  // A question has its own answer.
  if (asking !== null) return startText(s);
  if (reason !== null) return reason;
  if (said === null) return startText(s);
  return isStuck ? `${said} ${startText(s)}` : said;
}

/** `null` while everything is on the disk. */
const troubleOf = (s: PageRootState): Trouble | null =>
  s.page.trouble === null
    ? null
    : {
        text: s.page.trouble,
        again: startButton(s, "writes", ["Write it again", "Writing"]),
      };

/** The same in AR: whoever acts is told of it and has nothing to tap. */
export function heldBackView(
  s: PageRootState,
): { readonly text: string; readonly again: StartButton | null } | null {
  const trouble = troubleOf(s);
  const isActing = TAKING.includes(s.theater.session.state);
  return trouble && isActing ? { ...trouble, again: null } : trouble;
}

/** The page before and after AR. */
export function startView(s: PageRootState): StartView {
  const { scene, reason, asking } = s.page;
  const isOpen = scene.is === "open";
  const isStuck = scene.is === "busy" || scene.is === "failed";
  return {
    text: statusText(s, isStuck),
    isBad: (reason !== null && asking === null) || isStuck,
    does: isStuck ? "retry" : "start",
    start: isStuck
      ? startButton(s, null, ["Try again", ""], true)
      : startButton(
          s,
          "starting",
          ["Start AR", "Starting AR"],
          isOpen && s.page.hasAr === true,
        ),
    zip: zipButton(s),
    zipNote: zipNote(s),
    deletes: asking === null ? deleteButtons(s) : [],
    question: asking === null ? null : questionOf(s, asking),
    // It tells why a scene does not open, too.
    log: startButton(s, "log", ["Save the log", "Writing the log"], true),
    trouble: troubleOf(s),
  };
}
