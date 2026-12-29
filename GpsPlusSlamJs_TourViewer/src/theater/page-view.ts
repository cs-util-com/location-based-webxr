/**
 * What the theater page says and offers in each state: one main thing to do,
 * and beside it only what belongs to the moment.
 *
 * Sidecar: `page-view.ts.md`.
 */

import { called, calledFirst } from "./actor-words";
import {
  binToOffer,
  cutBy,
  keptTakes,
  lastDropped,
  SAME_MOMENT_S,
  takesReplacedBy,
  takesBeside,
  takesToEdit,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import { isCastStep, undoWords } from "./cast-words";
import { isOffered, sizeIn } from "./characters";
import { clipSecond } from "./clip-time";
import { isMuted } from "./mutes";
import { tidyOf, type Tidied } from "./pause-tidy";
import { pinsOf } from "./pin-edit";
import { troubleOf, type StartButton } from "./page-button";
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
import { count } from "./scene-words";
import { ownOf, type PageRootState, type TakeStatus } from "./page-slice";
import type { ScriptPageView } from "./script-page";
import { textMatch, textReady, type TextMatch } from "./script-ready";
import { isInText } from "./script-acting";
import type { SpeechBlocks } from "./speech-lanes";
import { LONGEST_TAKE_S } from "./take-maker";
import { goesOnFrom, MAY_EDIT, type FlowState } from "./theater-session-slice";
import { clock, endOf } from "./timeline";
import type { StripModel } from "./timeline-strip";

/** What a tap on a button of the dock asks for. */
export type ActId =
  | "place"
  | "move stage"
  | "leave stage"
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
  | "match lines"
  | "lines match"
  | "leave lines"
  | "bring rest"
  | "undo"
  | "redo"
  | "tidy"
  | "keep tidy"
  | "leave tidy"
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

export const inWords = new Intl.ListFormat("en");

/** `null` where nothing is known, as for a take nobody looked at yet. */
const statusOf = (
  { page }: PageRootState,
  takeId: string | undefined,
): TakeStatus | null => ownOf(page.takes, takeId ?? "") ?? null;

/** Statuses of a take of which nothing is seen or heard. */
const NOT_THERE: readonly (TakeStatus | null)[] = ["missing", "voiceless"];

/** Every take that still waits for a decision. */
export const undecided = ({ theater, page }: PageRootState): number =>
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
  return [act("bring back", `Bring back ${called(name)}'s take`)];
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
    // That is about everybody.
    if (step.kind === "tidy")
      return [act(id, `${word} tidying up`, { isDisabled })];
    const name = nameOf(scene, step.actorId);
    const what = isCastStep(step)
      ? undoWords(scene, step)
      : step.kind === "lines"
        ? `the lines of ${called(name)}`
        : step.kind === "rest"
          ? `the longer take of ${called(name)}`
          : `${step.kind} ${name}`;
    return [act(id, `${word} ${what}`, { isDisabled })];
  });
}

/** What tidying up would make of each scene, worked out once: it is asked for
 *  in every frame. */
const tidied = new WeakMap<
  TheaterScene,
  { readonly said: SpeechBlocks; readonly is: Tidied }
>();

/** What tidying up would change now; `null` for nothing, or where the pauses
 *  are not seen or may not be changed. */
export function tidyOffer(s: PageRootState): Tidied | null {
  const { document, session } = s.theater;
  const { scene, draft } = document;
  const isSeen = OPEN.includes(session.state) && session.pickedId === null;
  if (!isSeen || draft !== null || !canEditSpeeches(s)) return null;
  const said = s.page.speeches;
  let known = tidied.get(scene);
  if (known?.said !== said) {
    known = { said, is: tidyOf(takesToEdit(document), said) };
    tidied.set(scene, known);
  }
  return known.is.pauses.length > 0 ? known.is : null;
}

/** The same while it is shown. */
export const tidyingOf = (s: PageRootState): Tidied | null =>
  s.page.isTidying ? tidyOffer(s) : null;

function tidyButton(s: PageRootState): Act[] {
  const n = tidyOffer(s)?.pauses.length ?? 0;
  if (n === 0) return [];
  return [act("tidy", `Tidy up ${count(n, "pause", "pauses")}`)];
}

function tidyingView({ pauses }: Tidied): View {
  const lessS = pauses.reduce((sum, { fromS, toS }) => sum + fromS - toS, 0);
  const n = count(pauses.length, "pause gets", "pauses get");
  return {
    text: `${n} shorter, ${lessS.toFixed(1)}\u00a0s in all. Nothing is changed yet.`,
    acts: [main("keep tidy", "Keep"), act("leave tidy", "Leave it as it was")],
  };
}

/** Whom the person has beside them from `headS` on: ", while the King plays". */
function along(s: PageRootState, headS: number): string {
  const { document, session } = s.theater;
  const ids = keptTakes(document.scene)
    .filter((t) => t.actorId !== session.actorId && endOf(t) > headS)
    .filter((t) => !NOT_THERE.includes(statusOf(s, t.takeId)))
    .map((take) => take.actorId);
  const names = [...new Set(ids)].map((actorId) =>
    called(nameOf(document.scene, actorId)),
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
    ? `The files of ${called(nameOf(scene, draft!.actorId))}'s take cannot be read.`
    : null;
}

/** That a figure can be moved, where one is there. */
const moveWords = ({ theater }: PageRootState): string =>
  keptTakes(theater.document.scene).length > 0
    ? " Tap a figure to move it."
    : "";

/** What is known of the text before a take with it. */
const readyOf = ({ theater, page }: PageRootState) =>
  textReady(
    theater.document.scene,
    theater.session.actorId ?? "",
    page.speeches,
    LONGEST_TAKE_S,
  );

/** The recording of somebody who was acted without the text, beside their
 *  lines, while a person looks at both. */
export function matchOf({ theater, page }: PageRootState): TextMatch | null {
  const { document, session } = theater;
  const isBefore = session.state === "ready" || session.state === "retake";
  if (page.matchingId === null || !isBefore || page.busy !== null) return null;
  const { scene } = document;
  const { matchingId, speeches } = page;
  return textMatch(scene, session.actorId ?? "", matchingId, speeches);
}

const matchView = ({ name, lines }: TextMatch): View => ({
  text: `${name} was recorded without the text: ${count(lines.length, "speech", "speeches")} for ${count(lines.length, "line", "lines")}. Do they belong together? Tap a line to hear it.`,
  acts: [main("lines match", "Yes, they do"), act("leave lines", "No")],
});

/** Before a take that is acted with the text. It begins with the first line,
 *  wherever the play head is. */
function textReadyView(
  s: PageRootState,
  { text, lengthS, matchId }: NonNullable<ReturnType<typeof readyOf>>,
): View {
  const { document, session } = s.theater;
  const { actorId, againId } = session;
  const { scene } = document;
  const next = { actorId: actorId ?? "", startS: 0, lengthS, againId };
  const isAgain = takesReplacedBy(scene, next).length > 0;
  const whose = `Match ${called(nameOf(scene, matchId))}'s lines`;
  return {
    text: [
      text,
      isAgain ? " The old take stays until you keep the new one." : "",
    ].join(""),
    acts: [
      ...recordActs(s, nameOf(scene, actorId)),
      ...(matchId !== null && s.page.busy === null
        ? [act("match lines", whose)]
        : []),
    ],
  };
}

const recordActs = (s: PageRootState, name: string): Act[] => [
  s.page.busy === "microphone"
    ? busy("record", "Opening the microphone")
    : main("record", `Record ${called(name)}`, { look: "main record" }),
  ...(s.page.busy === null ? bringBack(s) : []),
];

function readyView(s: PageRootState, headS: number): View {
  const { document, session } = s.theater;
  const { actorId, againId } = session;
  const match = matchOf(s);
  if (match !== null) return matchView(match);
  const ready = readyOf(s);
  if (ready !== null) return textReadyView(s, ready);
  const next = { actorId: actorId ?? "", startS: headS, lengthS: 0.1, againId };
  const isAgain = takesReplacedBy(document.scene, next).length > 0;
  const name = nameOf(document.scene, actorId);
  const isOn = goesOnFrom(document.scene, session.continuesId, headS) !== null;
  const from = isOn ? `${calledFirst(name)} goes on from` : "From";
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
    acts: recordActs(s, name),
  };
}

/** How many of the own lines are in the take that waits; empty when all are,
 *  or when it was acted without the text. */
function linesWords(scene: TheaterScene, { actorId, lines }: NewTake): string {
  if (lines === undefined) return "";
  const own = (scene.parts ?? [])
    .flatMap((part) => part.lines)
    .filter((line) => line.actorId === actorId);
  const said = new Set(lines.map(({ lineId }) => lineId));
  const n = own.filter(({ id }) => said.has(id)).length;
  if (n === own.length) return "";
  return `${n} of ${count(own.length, "line is", "lines are")} in it.`;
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

/** That a figure is not seen as it was led; empty when it is. */
function wayWords(s: PageRootState, { takeId, actorId }: NewTake): string {
  const name = called(nameOf(s.theater.document.scene, actorId));
  return s.page.shortWays.includes(takeId)
    ? `Some of how ${name} was led is missing: from there on it is carried along.`
    : "";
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
    `${calledFirst(name)}'s take, ${clock(draft!.lengthS)}. Not kept yet.`,
    statusOf(s, takeId) === "mute" ? "Its voice cannot be played here." : "",
    s.page.silent.includes(takeId)
      ? "The microphone was silent for at least part of the take."
      : "",
    s.page.onFloor === takeId
      ? `No surface was seen below ${called(name)}, so it stands on the floor.`
      : "",
    wayWords(s, draft!),
    linesWords(scene, draft!),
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
  const parts = [
    reason === null
      ? `${calledFirst(name)}'s take of ${length} waits for your decision.`
      : `${reason} ${calledFirst(name)}'s take is safe up to there: ${length}.`,
    wayWords(s, draft!),
  ];
  return {
    text: parts.filter(Boolean).join(" "),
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
  const lengthS = clipSecond(take, ownOf(page.lengths, takeId) ?? 0);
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
  const name = `${calledFirst(nameOf(scene, picked.actorId))}'s take, ${spanOf(picked)}`;
  const isMissing = statusOf(s, picked.takeId) === "missing";
  if (isMissing) {
    return {
      text: `${name}: its files cannot be read on this phone. Record it again.`,
      acts: [main("retake picked", "Retake"), act("delete", "Delete")],
    };
  }
  // With the text a take begins with the first line, and goes on from none.
  const isText = isInText(scene, picked.actorId);
  const isIn = !isText && goesOnFrom(scene, picked.takeId, headS) !== null;
  const goesOn = isIn
    ? `A new one goes on from ${clock(headS)}.`
    : "Move the line into it to go on from there.";
  const rest = restWords(s, picked);
  const parts = [
    `${name}.`,
    wayWords(s, picked),
    rest,
    isText ? "" : goesOn,
    `Tap ${called(nameOf(scene, picked.actorId))} to move it.`,
  ];
  // Always the same buttons in the same places: the line moves meanwhile.
  const look = (isMain: boolean) => ({ look: isMain ? "main" : "" }) as const;
  return {
    text: parts.filter(Boolean).join(" "),
    acts: [
      ...(isText
        ? []
        : [
            act("continue", "Continue here", {
              ...look(isIn),
              isDisabled: !isIn,
            }),
          ]),
      act("retake picked", "Retake", look(!isIn)),
      act("delete", "Delete"),
      ...(rest === "" ? [] : [act("bring rest", "Bring back the rest")]),
    ],
  };
}

/** `words`, which ask to tap a name, when there is one. */
const whoCanPlay = ({ actors }: TheaterScene, words: string): string =>
  actors.length > 0 ? words : "This scene has no characters.";

function takesView(s: PageRootState, headS: number): View {
  const { scene } = s.theater.document;
  const takes = keptTakes(scene);
  const { pickedId } = s.theater.session;
  const picked = takes.find((take) => take.takeId === pickedId);
  if (picked !== undefined) return pickedView(s, picked, headS);
  return takes.length === 0
    ? {
        text: `No takes. ${whoCanPlay(scene, "Tap a name to play it.")}`,
        acts: [...undoButtons(s), ...fromBin(s)],
      }
    : {
        text: "Tap a figure or its name to move it, a take to change it.",
        acts: [
          main("export", "Export the scene"),
          ...tidyButton(s),
          MOVE,
          ...undoButtons(s),
          ...fromBin(s),
        ],
      };
}

/** Whether somebody this page can draw has no take yet. */
const isSomebodyLeft = (scene: TheaterScene): boolean =>
  scene.actors.some(
    ({ actorId, libraryId }) =>
      isOffered(libraryId, scene.figures) &&
      keptTakes(scene).every((take) => take.actorId !== actorId),
  );

const EMPTY: View = { text: "", acts: [] };
const MOVE = act("move stage", "Move the stage");

function placingView({ page, theater }: PageRootState): View {
  const { hasSurface, hasGhosts } = page;
  const seen = hasGhosts
    ? "Your scene will stand like this. Walk around the ring to turn it."
    : "The ring is your stage. All takes share it.";
  const isMoved = theater.session.movesFrom !== null;
  return {
    text: hasSurface
      ? seen
      : "Point the phone at the floor and move it a little.",
    acts: [
      main("place", "Put the stage here", { isDisabled: !hasSurface }),
      ...(isMoved ? [act("leave stage", "Leave it where it was")] : []),
    ],
  };
}

const VIEWS: Readonly<
  Record<FlowState, (s: PageRootState, headS: number) => View>
> = {
  "not-in-ar": () => EMPTY,
  placing: placingView,
  choosing(s) {
    const { document, session } = s.theater;
    if (keptTakes(document.scene).length > 0) {
      return {
        text: "Who do you play next? Tap a name, or a figure to move it.",
        acts: [...tidyButton(s), MOVE, ...undoButtons(s)],
      };
    }
    return {
      text: whoCanPlay(document.scene, "Who do you play first? Tap a name."),
      acts: [
        ...(session.actorId === null ? [MOVE] : []),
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
    const saved = `${calledFirst(nameOf(document.scene, session.actorId))}'s take is saved.${moveWords(s)}`;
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
  const tidying = tidyingOf(s);
  const { text, acts } =
    tidying !== null
      ? tidyingView(tidying)
      : selectedId === null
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

/** Whether speeches may be moved and cropped now: nothing is recorded, written
 *  or deleted, and every take was read. Before that nobody knows who speaks in
 *  it, and it would be moved as a whole. Nor while takes wait behind the one
 *  being asked about: they would not move with the play. */
export function canEditSpeeches(s: PageRootState): boolean {
  const { document, session } = s.theater;
  const { draft } = document;
  const takes = [...keptTakes(document.scene), ...(draft ? [draft] : [])];
  const isRead = takes.every((take) => {
    const status = statusOf(s, take.takeId);
    return status !== null && status !== "reading";
  });
  const isFree =
    !session.isPurging && s.page.busy === null && s.page.waiting.length === 0;
  // Beside a take with the text the others speak when their lines come: what is
  // moved before it is kept would be placed anew.
  const isPlaced = draft?.lines !== undefined;
  return MAY_EDIT.includes(session.state) && isFree && isRead && !isPlaced;
}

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
  const { document } = s.theater;
  const { scene } = document;
  const kept = takesBeside(document);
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
  const knownOf = ({ takeId }: NewTake) => ({
    isMissing: statusOf(s, takeId) === "missing",
    hasSound: statusOf(s, takeId) === "ready",
  });
  const fades = new Set(fading(s).map((take) => take.takeId));
  const blocks: StripModel["blocks"][number][] = cutForNew(s).map((take) => ({
    take,
    look:
      take.takeId === pickedId
        ? "picked"
        : fades.has(take.takeId)
          ? "fades"
          : "",
    ...knownOf(take),
  }));
  if (draft !== null) {
    blocks.push({ take: draft, look: "draft", ...knownOf(draft) });
  }
  const isOpen = OPEN.includes(state);
  const isBusy = s.page.busy !== null;
  const selectedId = selectedOf(s);
  const tidying = tidyingOf(s);
  // What is shown now is not touched, but listened to.
  const isBehind = sheetOf(s) !== null || tidying !== null;
  const lanes = scene.actors.flatMap((actor, n) => {
    const isUsed = blocks.some((b) => b.take.actorId === actor.actorId);
    const isNow = actor.actorId === (selectedId ?? actorId);
    const isFree =
      isOpen && !isBehind && isOffered(actor.libraryId, scene.figures);
    const isShown = isUsed || isNow || isFree;
    const { name, actorId: of } = actor;
    const tap = nameTapOf(s, of);
    const lane = { actorId: of, name, n, isUsed, isNow, tap };
    return isShown ? [{ ...lane, isMuted: isMuted(s, of) }] : [];
  });
  // There no pin is gone to.
  const pinned = isBehind ? [] : scene.actors;
  const dots = pinned.flatMap(({ actorId: of }) =>
    pinsOf(scene, of).map(({ on, n, sceneS }) => ({
      ...{ actorId: of, takeId: on, n, sceneS },
      isPicked: of === selectedId,
    })),
  );
  return {
    look: isBusy ? "still" : isBehind ? "desk" : lookOf(state),
    lanes,
    blocks,
    dots,
    live:
      state === "recording" ? { actorId: actorId ?? "", startS: headS } : null,
    canEdit: tidying === null && canEditSpeeches(s),
    tidied: tidying?.pauses ?? null,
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

const LEAD_HINT =
  "Lead it with your phone: press down to duck, swing up to jump.";

interface TakingView {
  readonly count: { readonly big: string; readonly words: string } | null;
  readonly running: { readonly name: string; readonly time: string } | null;
  /** What a thumb on the lower part of the screen does. */
  readonly thumb: string | null;
}

function countView(
  { name, sizeM }: { readonly name: string; readonly sizeM: number },
  leftS: number,
  isOn: boolean,
  isLed: boolean,
): TakingView["count"] {
  if (leftS < -LOST_AFTER_S) {
    const words = "Move the phone a little, so that it finds its place.";
    return { big: "", words };
  }
  const where = isCarried(sizeM) ? "in front of your phone" : "where you are";
  // Whoever is not led is seen there while the count runs. The way of a led one
  // is joined to its last take: begun elsewhere it plays beside where it was.
  const goesOn = isLed
    ? "goes on from where it stood, so begin there"
    : "goes on from where it stands";
  const stands = isOn ? goesOn : `will stand ${where}`;
  return {
    big: String(Math.max(0, Math.ceil(leftS))),
    words: `You are ${called(name)}. ${calledFirst(name)} ${stands}.${isLed ? ` ${LEAD_HINT}` : ""}`,
  };
}

/** Over the picture of the camera: `leftS` until the take begins, below 0
 *  while it waits for the phone, and `ranS` that it has run. */
export function takingView(
  { theater: { document, session }, page }: PageRootState,
  leftS: number | null,
  ranS: number,
): TakingView {
  const actor = document.scene.actors.find(
    ({ actorId }) => actorId === session.actorId,
  );
  const { name, libraryId } = actor ?? { name: "", libraryId: "" };
  const { sizeM } = sizeIn(document.scene.figures, libraryId);
  if (session.state === "countdown") {
    return {
      count: countView(
        { name, sizeM },
        leftS ?? 0,
        session.continuesId !== null,
        page.isLeading && isCarried(sizeM),
      ),
      running: null,
      thumb: "Tap to cancel",
    };
  }
  // With the text all of it is on the page of the script.
  if (session.state !== "recording" || session.script !== undefined) {
    return { count: null, running: null, thumb: null };
  }
  return {
    count: null,
    running: { name, time: timeWords(ranS) },
    thumb: "Hold to end",
  };
}

function timeWords(ranS: number): string {
  const endsIn = LONGEST_TAKE_S - ranS;
  const ending = endsIn <= ENDING_S ? `, ends in ${Math.ceil(endsIn)}` : "";
  return `${clock(ranS)}${ending}`;
}

/** The page of the script while a take is counted down or made with it. */
export function textView(
  { theater: { session } }: PageRootState,
  ranS: number,
  hears: boolean,
): ScriptPageView | null {
  const { script: run, state } = session;
  if (run === undefined || !TAKING.includes(state)) return null;
  const isRunning = state === "recording";
  const now = isRunning ? ranS : 0;
  return { run, now, isRunning, hears, time: timeWords(now) };
}

/** What is not on the disk, told in AR: whoever acts is told of it and has nothing to tap. */
export function heldBackView(
  s: PageRootState,
): { readonly text: string; readonly again: StartButton | null } | null {
  const trouble = troubleOf(s);
  const isActing = TAKING.includes(s.theater.session.state);
  return trouble && isActing ? { ...trouble, again: null } : trouble;
}
