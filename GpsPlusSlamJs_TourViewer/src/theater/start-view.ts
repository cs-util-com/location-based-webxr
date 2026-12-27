/**
 * What the page says and offers before and after AR: the scene that is open
 * as a card with one main thing to do, the others as tiles, and what can be
 * done beside that.
 *
 * Sidecar: `start-view.ts.md`.
 */

import { called } from "./actor-words";
import {
  actedAfter,
  binnedTakes,
  keptTakes,
  NEW_SCENE,
  SAME_MOMENT_S,
  type NewTake,
} from "../theater-document";
import { isPainted, sizeIn } from "./characters";
import { clipSecond } from "./clip-time";
import { markNow } from "./last-copy";
import type { OwnFigure } from "./own-figure";
import {
  startButton,
  troubleOf,
  type StartButton,
  type Trouble,
} from "./page-button";
import {
  ownOf,
  undecidedTakes,
  type Deletes,
  type PageRootState,
} from "./page-slice";
import { inWords, undecided } from "./page-view";
import {
  hasCastOrScript,
  isPrepared,
  lanesOf,
  listed,
  type Lane,
  type ListedScene,
} from "./scene-list";
import {
  count,
  dayAndTime,
  lastCopyWords,
  originWords,
  titleOf,
  type NamedScene,
} from "./scene-words";
import { isCropped } from "./speech-lanes";
import { clock, endOf } from "./timeline";

/** A take in the strip, as parts of its whole length. */
interface Block {
  readonly left: number;
  readonly width: number;
  /** Nobody has decided about it. */
  readonly isWaiting: boolean;
}

/** Whose picture this page does not paint itself. */
export interface OwnPart {
  /** The scene that has the picture. */
  readonly sceneId: string;
  readonly name: string;
  /** Nothing when the scene does not have it either. */
  readonly figure?: OwnFigure;
}

/** One who plays, on the stage and in the strip below it. */
export interface PlayedPart {
  readonly libraryId: string;
  readonly own?: OwnPart;
  /** Its place among all of the scene: whoever has it has one colour. */
  readonly place: number;
  /** How tall its picture is, a part of the stage's height. */
  readonly tall: number;
  readonly blocks: readonly Block[];
}

/** The drawing of a scene. */
export interface PlayView {
  /** The same in words. */
  readonly label: string;
  readonly parts: readonly PlayedPart[];
}

/** A scene that a tap opens. */
export interface TileView {
  readonly sceneId: string;
  readonly title: string;
  /** Day and time; empty when that is the title. */
  readonly day: string;
  readonly length: string;
  /** `null`: nobody plays in it. */
  readonly play: PlayView | null;
  /** What sets it apart from the others. */
  readonly marks: readonly string[];
  readonly isDisabled: boolean;
  /** Deletes a scene that this page cannot open and never will: what the
   *  button is called; `null` for any other one, which can be opened first. */
  readonly deletes: string | null;
}

export interface CardView {
  /** What the page has:
   *  - `welcome`: nothing yet, and no other scene.
   *  - `scene`: the one that is open.
   *  - `opening`: this one, as far as it is known, is on its way.
   *  - `file`: what is in a file is on its way.
   *  - `stuck`: none. */
  readonly is: "welcome" | "scene" | "opening" | "file" | "stuck";
  readonly sceneId: string | null;
  readonly title: string;
  readonly facts: string;
  readonly origin: string;
  readonly play: PlayView | null;
  readonly notes: readonly string[];
  /** The way to the page of who plays, with their names; `null` where there
   *  is no scene, or nothing was done to it yet. */
  readonly cast: (StartButton & { readonly names: string }) | null;
  /** Whether there is a copy, and the way to one; `null` when a copy would
   *  have nothing in it. */
  readonly copy: { readonly words: string; readonly zip: StartButton } | null;
}

/** Asks before something is deleted for good. */
interface QuestionView {
  readonly title: string;
  /** What goes. */
  readonly text: string;
  /** Whether there is a copy; empty where a copy does not hold what goes. */
  readonly copied: string;
  /** Saves first what would go; `null` where the file does not hold it, or
   *  where one that does was saved. */
  readonly zip: StartButton | null;
  readonly yes: StartButton;
  readonly no: StartButton;
}

/** What else can be done with the open scene. */
interface MoreView {
  readonly title: string;
  readonly name: string;
  /** What it is called without one. */
  readonly unnamed: string;
}

interface StartView {
  readonly text: string;
  readonly isBad: boolean;
  /** The text is what the last step said, and not only how things are, which
   *  the card shows. */
  readonly isSaid: boolean;
  readonly card: CardView;
  /** `retry`: opens the scene again; `start`: AR. */
  readonly does: "start" | "retry";
  readonly start: StartButton;
  /** What to think of before AR; empty for nothing. */
  readonly hint: string;
  readonly others: readonly TileView[];
  /** The scenes of this phone cannot be read, and the way to try again. */
  readonly unlisted: Trouble | null;
  readonly begin: StartButton;
  readonly openFile: StartButton;
  /** While a file is on its way: ends that. */
  readonly callOff: StartButton | null;
  /** What the zip would hold and what not; empty when there is nothing. */
  readonly zipNote: string;
  /** That cropped words are in it all the same; empty when none are. */
  readonly cropNote: string;
  /** What can be deleted for good; nothing while one is asked about. */
  readonly deletes: readonly (StartButton & { readonly asks: Deletes })[];
  /** What was said is said in there, not on the page. */
  readonly more: MoreView | null;
  readonly question: QuestionView | null;
  readonly log: StartButton;
  /** The log is offered beside what is said: something failed, or a scene
   *  that opens may be one that never does. */
  readonly wantsLog: boolean;
  readonly trouble: Trouble | null;
  /** The browser may clear the scenes, and nobody has been told. */
  readonly mayBeCleared: boolean;
}

const lostNote = (n: number): string =>
  `${count(n, "recording", "recordings")} cannot be read here. The saved file holds what is there.`;

const refusedNote = (n: number): string =>
  `${count(n, "scene file", "scene files")} cannot be read here. The saved file holds ${n === 1 ? "it" : "them"}.`;

type Part = "refused" | "kept" | "waiting" | "binned" | "unusable";

const countsOf = (s: PageRootState): Readonly<Record<Part, number>> => {
  const { scene } = s.theater.document;
  return {
    refused: s.page.refused,
    kept: keptTakes(scene).length,
    waiting: undecided(s),
    binned: binnedTakes(scene).length,
    unusable: s.page.unusable.length,
  };
};

const PART_WORDS: Readonly<Record<Part, readonly [string, string, string]>> = {
  refused: ["scene file", "scene files", "that cannot be read here"],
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

/** The same with what that says of somebody: a scene file that cannot be read
 *  holds no voice. */
function peopleInWords(s: PageRootState, parts: readonly Part[]): string {
  const held = partsInWords(s, parts);
  const ofPeople = parts.filter((part) => part !== "refused");
  return partsInWords(s, ofPeople) === ""
    ? held
    : `${held}, with voice and movement`;
}

/** Of how many takes of the scene the recording goes on behind their end, as
 *  far as they were read. */
const cutTakes = ({ theater, page }: PageRootState): number =>
  keptTakes(theater.document.scene).filter(
    (take) =>
      clipSecond(take, ownOf(page.lengths, take.takeId) ?? 0) >
      take.lengthS + SAME_MOMENT_S,
  ).length;

/** Says of the recordings behind a cut that they are not in `file`; empty
 *  without one, and true of any while they are not read. */
function restNote(s: PageRootState, file: string): string {
  const isUnread = keptTakes(s.theater.document.scene).some(
    ({ takeId }) => ownOf(s.page.lengths, takeId) === undefined,
  );
  if (isUnread) {
    return `If a take was cut shorter, the rest of its recording is not in ${file}.`;
  }
  const n = cutTakes(s);
  if (n === 0) return "";
  const takes = count(n, "take", "takes");
  return `What was recorded behind the end of ${takes} is not in ${file}.`;
}

/** Says of the takes outside of the bin that they lose what holds them when
 *  it is emptied: the pins of one before them. Empty without any. */
function movedNote(s: PageRootState): string {
  const { scene } = s.theater.document;
  const isHeld = (take: NewTake): boolean => {
    const older = actedAfter(scene, take);
    if (older === undefined || older.status === "kept") return false;
    return older.pins !== undefined || isHeld(older);
  };
  const left = [...keptTakes(scene), ...undecidedTakes(s)];
  const n = left.filter(isHeld).length;
  if (n === 0) return "";
  const go =
    n === 1
      ? "goes on from there: its figure"
      : "go on from there: their figures";
  return `${count(n, "take", "takes")} ${go} may stand differently afterwards.`;
}

/** What the zip holds. */
const ZIPPED: readonly Part[] = ["refused", "kept", "waiting", "unusable"];

/** What the zip of the open scene would hold, in words: whoever hands it on
 *  hands on a voice. */
function zipNote(s: PageRootState): string {
  const held = peopleInWords(s, ZIPPED);
  if (held === "") return "";
  const hasNoTake = partsInWords(s, DELETES.scene.parts.slice(1)) === "";
  const parts = [
    `It holds ${held}.`,
    hasNoTake ? "" : "Takes you dropped or replaced are not in it.",
    restNote(s, "it either"),
  ];
  return parts.filter(Boolean).join(" ");
}

/** Said to whoever cropped a word and hands the file on: it is still in it.
 *  Nobody else has to read of it. */
function cropNote(s: PageRootState): string {
  const { scene } = s.theater.document;
  const zipped = [...keptTakes(scene), ...undecidedTakes(s)];
  return zipped.some((take) =>
    isCropped(take, ownOf(s.page.speeches, take.takeId)),
  )
    ? "Cropped words stay in the saved file, so that the crop can be taken back."
    : "";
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
      `This deletes ${what}. The file you can save here does not hold ${n === 1 ? "it" : "them"}.`,
  },
  lost: {
    label: "Delete what cannot be read",
    parts: ["unusable"],
    asks: (what, n) =>
      `This deletes ${what}, with whatever voice and movement is in there. First try to close this page and open it again: it may be able to read ${n === 1 ? "it" : "them"} then.`,
  },
  scene: {
    label: "Delete the scene",
    parts: ["refused", "kept", "waiting", "binned", "unusable"],
    asks: (what) =>
      what === ""
        ? "This deletes the scene. Nothing is recorded in it."
        : `This deletes the whole scene: ${what}.`,
  },
};

/** Whether the open scene stays among the others though nothing is recorded
 *  in it: it has a name, a voice of its own for somebody or the like, or was
 *  one of them for another reason. */
const isListed = ({ theater, page }: PageRootState): boolean =>
  page.scene.is === "open" &&
  ((theater.document.scene.name ?? null) !== null ||
    isPrepared(theater.document.scene) ||
    page.scenes?.some(
      ({ sceneId, lanes, waiting, unusable }) =>
        sceneId === page.sceneId && lanes.length + waiting + unusable === 0,
    ) === true);

const deleteButtons = (s: PageRootState): StartView["deletes"] =>
  (["bin", "lost", "scene"] as const)
    .filter(
      (asks) =>
        partsInWords(s, DELETES[asks].parts) !== "" ||
        (asks === "scene" && isListed(s)),
    )
    .map((asks) => ({
      asks,
      ...startButton(s, null, [DELETES[asks].label, ""]),
    }));

const zipButton = (s: PageRootState, label = "Save a copy"): StartButton =>
  startButton(s, "zip", [label, "Saving the copy"]);

/** What the question is about, before it says what goes. */
const titleOfQuestion = (asking: Deletes, title: string): string =>
  ({
    bin: "Empty the bin?",
    lost: "Delete what cannot be read?",
    scene: `Delete "${title}"?`,
  })[asking];

function questionOf(
  s: PageRootState,
  asking: Deletes,
  title: string,
  { copy }: CardView,
): QuestionView {
  const { parts, asks } = DELETES[asking];
  const counts = countsOf(s);
  const n = parts.reduce((sum, part) => sum + counts[part], 0);
  const hasFile =
    partsInWords(
      s,
      parts.filter((part) => ZIPPED.includes(part)),
    ) !== "";
  const isSaved = s.page.copy !== null && s.page.copy.of === markNow(s);
  const text = [
    asks(
      asking === "lost" ? partsInWords(s, parts) : peopleInWords(s, parts),
      n,
    ),
    hasFile && counts.binned > 0
      ? "The file does not hold the takes that you dropped, replaced or deleted."
      : "",
    hasFile && parts.includes("kept") ? restNote(s, "the file") : "",
    asking === "bin" ? movedNote(s) : "",
    "This cannot be undone.",
  ];
  return {
    title: titleOfQuestion(asking, title),
    text: text.filter(Boolean).join(" "),
    copied: hasFile ? (copy?.words ?? "") : "",
    zip: hasFile && !isSaved ? zipButton(s, "Save a copy first") : null,
    yes: startButton(s, asking, ["Delete for good", "Deleting"]),
    no: startButton(s, null, ["Keep it", ""]),
  };
}

/** The same for a scene of the list, which is not open and of which only its
 *  name in the list is known. */
function listedQuestion(s: PageRootState, title: string): QuestionView {
  const isUsable = s.page.scene.is !== "opening";
  return {
    title: titleOfQuestion("scene", title),
    text: "This deletes the whole scene, with all recordings in it. Another version of this page made it, so this one cannot show what is in it or save a copy. This cannot be undone.",
    copied: "",
    zip: null,
    yes: startButton(s, "listed", ["Delete for good", "Deleting"], isUsable),
    no: startButton(s, null, ["Keep it", ""], isUsable),
  };
}

const MORE_IN_AR = "Decide in AR.";
export const NO_AR =
  "There is no AR here. Open this page in Chrome on an Android phone.";

/** Whether nothing was ever done to the open scene: no other one like it is
 *  worth a button, and nobody would look for it. */
function isBare({ theater, page }: PageRootState): boolean {
  const { scene, draft } = theater.document;
  const { waiting, unusable, refused } = page;
  const n = scene.takes.length + waiting.length + unusable.length + refused;
  const isUntouched = (scene.name ?? null) === null && !isPrepared(scene);
  return page.scene.is === "open" && n === 0 && !draft && isUntouched;
}

/** Whether it may be the first visit: only the list tells, and that is on its
 *  way. */
const isUnknown = (s: PageRootState): boolean =>
  s.page.scenes === null && s.page.unlisted === null && isBare(s);

/** How things are, for whoever does not see the card. */
function startText(s: PageRootState): string {
  const { scene, goingTo } = s.page;
  if (goingTo?.is === "file") return "Opening the file.";
  if (goingTo?.is === "new") return "Opening a new scene.";
  if (goingTo !== null || scene.is === "opening") return "Opening your scene.";
  if (scene.is === "busy") {
    return "This scene is open in another tab. Close it there and try again.";
  }
  if (scene.is === "failed") return scene.why;
  if (s.page.hasAr === false) return NO_AR;
  if (isUnknown(s)) return "Opening your scene.";
  const { refused, kept, waiting, unusable } = countsOf(s);
  const lines = [
    kept > 0 ? `The scene has ${count(kept, "take", "takes")}.` : "",
    kept + refused === 0 ? "Nothing is recorded yet." : "",
    waiting === 0
      ? ""
      : `${count(waiting, "take waits", "takes wait")} for your decision.`,
    unusable === 0 ? "" : lostNote(unusable),
    refused === 0 ? "" : refusedNote(refused),
  ];
  return lines.filter(Boolean).join(" ");
}

// ---- the drawing of a scene ----

/** One that has no name of its own yet. */
const NO_ID = "000000000-0000";

const lengthOf = (lanes: readonly Lane[]): number =>
  Math.max(0, ...lanes.flatMap((lane) => lane.takes).map(endOf));

/** A person and a figure for the hand, metres, and how tall each stands on the
 *  stage of a card. One of 6 to 1, as they are, would be a dot. */
const PERSON = { sizeM: 1.7, tall: 0.8 } as const;
const HANDY = { sizeM: 0.3, tall: 0.5 } as const;
/** The stage ends above, and a dot is nobody. */
const TALL = { least: 0.3, most: 0.9 } as const;

function tallOf(sizeM: number): number {
  const k =
    Math.log(sizeM / HANDY.sizeM) / Math.log(PERSON.sizeM / HANDY.sizeM);
  const tall = HANDY.tall + (PERSON.tall - HANDY.tall) * k;
  return Math.min(TALL.most, Math.max(TALL.least, tall));
}

function playOf(sceneId: string, lanes: readonly Lane[]): PlayView {
  const wholeS = lengthOf(lanes);
  return {
    label: inWords.format(lanes.map((lane) => lane.name)),
    parts: lanes.map(({ libraryId, name, figure, place, takes }) => ({
      libraryId,
      ...(!isPainted(libraryId) && {
        own: { sceneId, name, ...(figure && { figure }) },
      }),
      place,
      tall: tallOf(sizeIn(figure && [figure], libraryId).sizeM),
      blocks: takes.map(({ startS, lengthS, isWaiting }) => ({
        left: startS / wholeS,
        width: lengthS / wholeS,
        isWaiting,
      })),
    })),
  };
}

/** Everybody who can be played, the small one last. */
const WELCOME: PlayView = playOf(
  NO_ID,
  NEW_SCENE.actors.map((actor, place) => ({ ...actor, place, takes: [] })),
);

// ---- the scenes ----

/** The one that the page is on its way to, as it was listed. */
function targetOf({ page }: PageRootState): ListedScene | null {
  const { goingTo, scenes } = page;
  if (goingTo?.is !== "scene") return null;
  return scenes?.find((one) => one.sceneId === goingTo.sceneId) ?? null;
}

/** The scene that is open as an entry of the list, as it is now. */
function openOne(s: PageRootState): ListedScene & NamedScene {
  const { scene } = s.theater.document;
  const { unusable, refused, sceneId } = s.page;
  const waiting = undecidedTakes(s);
  const lanes = lanesOf(scene, keptTakes(scene), waiting);
  const { name = null, importedFrom = null } = scene;
  const content = {
    ...{ name, importedFrom, lanes },
    lengthS: lengthOf(lanes),
    waiting: waiting.length,
    unusable: unusable.length + refused,
    refused,
  };
  return {
    ...listed(sceneId ?? NO_ID, content, "here"),
    isNew:
      scene.takes.length + waiting.length + content.unusable === 0 &&
      !hasCastOrScript(scene),
  };
}

const notKept = (n: number): string =>
  `${count(n, "take is", "takes are")} not kept`;

function tileOf(
  s: PageRootState,
  all: readonly NamedScene[],
  scene: ListedScene,
  nowMs: number,
): TileView {
  const { sceneId, name, lanes, waiting, open } = scene;
  const { unusable, refused, isReadable, isOtherVersion } = scene;
  const lost = unusable - refused;
  const { goingTo, busy } = s.page;
  const marks = [
    originWords(all, scene, nowMs, true),
    open === "elsewhere" ? "Open in another tab" : "",
    waiting > 0 ? notKept(waiting) : "",
    lost > 0 && lanes.length === 0
      ? `${count(lost, "recording", "recordings")} cannot be read`
      : "",
    refused > 0 && lanes.length === 0
      ? `${count(refused, "scene file", "scene files")} cannot be read`
      : "",
    isOtherVersion ? "Made by another version of this page" : "",
    isReadable || isOtherVersion ? "" : "Cannot be read right now",
  ];
  return {
    sceneId,
    title: titleOf(all, scene, nowMs),
    day: name === null ? "" : dayAndTime(scene.madeAtMs, nowMs),
    length: lanes.length === 0 ? "" : clock(lengthOf(lanes)),
    play: lanes.length === 0 ? null : playOf(sceneId, lanes),
    marks: marks.filter(Boolean),
    isDisabled:
      busy !== null || goingTo !== null || s.page.scene.is === "opening",
    deletes: isOtherVersion ? `Delete ${titleOf(all, scene, nowMs)}` : null,
  };
}

// ---- the card ----

const EMPTY_CARD = {
  ...{ sceneId: null, facts: "", origin: "", play: null },
  ...{ notes: [], cast: null, copy: null },
};

function notesOf(s: PageRootState): string[] {
  const { refused, kept, waiting, unusable } = countsOf(s);
  return [
    kept + waiting + unusable + refused === 0 ? "Nothing is recorded yet." : "",
    waiting > 0 ? `${notKept(waiting)} yet. ${MORE_IN_AR}` : "",
    unusable > 0 ? lostNote(unusable) : "",
    refused > 0 ? refusedNote(refused) : "",
    s.page.hasAr === false ? NO_AR : "",
  ].filter(Boolean);
}

/** On its way: what is known of it stands there already. */
function comingCard(
  s: PageRootState,
  all: readonly NamedScene[],
  nowMs: number,
): CardView {
  const target = targetOf(s);
  const known =
    target === null
      ? {
          title: s.page.goingTo?.is === "new" ? "New play" : "Your scene",
          notes: [startText(s)],
        }
      : {
          ...headOf(all, target, nowMs),
          play:
            target.lanes.length === 0
              ? null
              : playOf(target.sceneId, target.lanes),
          notes: ["Opening"],
        };
  return { ...EMPTY_CARD, is: "opening", ...known };
}

/** What stands over the card of a scene. */
function headOf(
  all: readonly NamedScene[],
  scene: ListedScene & NamedScene,
  nowMs: number,
): Pick<CardView, "sceneId" | "title" | "facts" | "origin"> {
  const { sceneId, name, lanes, madeAtMs } = scene;
  const facts = [
    name === null ? "" : dayAndTime(madeAtMs, nowMs),
    lanes.length === 0 ? "" : clock(lengthOf(lanes)),
  ];
  return {
    sceneId,
    title: titleOf(all, scene, nowMs),
    facts: facts.filter(Boolean).join(" · "),
    origin: originWords(all, scene, nowMs),
  };
}

function castButton(s: PageRootState): NonNullable<CardView["cast"]> {
  const { actors } = s.theater.document.scene;
  const names = inWords.format(actors.map((actor) => actor.name));
  return {
    ...startButton(s, null, ["Who plays", ""]),
    names: names || "Nobody yet",
  };
}

function cardOf(
  s: PageRootState,
  all: readonly NamedScene[],
  mine: (ListedScene & NamedScene) | null,
  nowMs: number,
): CardView {
  const { scene, copy, goingTo, hasAr } = s.page;
  if (goingTo?.is === "file") {
    return { ...EMPTY_CARD, is: "file", title: "Opening the file" };
  }
  if (goingTo !== null || scene.is === "opening" || isUnknown(s)) {
    return comingCard(s, all, nowMs);
  }
  if (mine === null) {
    return { ...EMPTY_CARD, is: "stuck", title: startText(s) };
  }
  if (isBare(s) && all.length === 1 && s.page.unlisted === null) {
    const notes = hasAr === false ? [NO_AR] : [];
    return {
      ...EMPTY_CARD,
      ...{ is: "welcome", title: "", play: WELCOME, notes },
    };
  }
  const { lanes, sceneId } = mine;
  const isCurrent = copy !== null && copy.of === markNow(s);
  return {
    ...headOf(all, mine, nowMs),
    is: "scene",
    play: lanes.length === 0 ? null : playOf(sceneId, lanes),
    notes: notesOf(s),
    cast: castButton(s),
    copy:
      zipNote(s) === ""
        ? null
        : { words: lastCopyWords(copy, isCurrent, nowMs), zip: zipButton(s) },
  };
}

/** The microphone hears those who play already; empty when nobody does. */
export function headphones({ theater }: PageRootState): string {
  const { scene } = theater.document;
  const playing = new Set(keptTakes(scene).map((take) => take.actorId));
  if (playing.size === 0) return "";
  const [one] = scene.actors.filter((actor) => playing.has(actor.actorId));
  const others = playing.size === 1 ? called(one!.name) : "the others";
  return `Wear headphones: the microphone hears ${others} too.`;
}

// ---- the page ----

/** What the last step said, if anything, and how things are. */
function statusText(s: PageRootState, isStuck: boolean): string {
  const { reason, said } = s.page;
  if (reason !== null) return reason;
  if (said === null) return startText(s);
  return isStuck ? `${said} ${startText(s)}` : said;
}

/** All that is known of, the open one first, and those that stand beside the
 *  card. */
function shelfOf(s: PageRootState, mine: (ListedScene & NamedScene) | null) {
  const { scenes, sceneId, goingTo } = s.page;
  const closed = (scenes ?? []).filter((one) => one.sceneId !== sceneId);
  const all = mine === null ? closed : [mine, ...closed];
  // Whoever leaves a scene sees it go to the others at once.
  const isLeft = goingTo?.is === "scene" || goingTo?.is === "new";
  const coming = targetOf(s)?.sceneId ?? null;
  const beside = isLeft && !isBare(s) ? all : closed;
  return { all, others: beside.filter((one) => one.sceneId !== coming) };
}

/** What the scene that is open is called. */
export function openTitle(s: PageRootState, nowMs: number): string {
  const mine = openOne(s);
  return titleOf(shelfOf(s, mine).all, mine, nowMs);
}

/** Whether AR can be started as soon as nothing else runs. */
const isReadyForAr = ({ page }: PageRootState): boolean =>
  page.scene.is === "open" && page.hasAr === true;

const mainButton = (s: PageRootState, isStuck: boolean): StartButton =>
  isStuck
    ? startButton(s, null, ["Try again", ""], true)
    : startButton(s, "starting", ["Start AR", "Starting AR"], isReadyForAr(s));

/** The ways to another scene, and back from one of them. */
function waysOf(
  s: PageRootState,
): Pick<StartView, "begin" | "openFile" | "callOff"> {
  const { scene, goingTo } = s.page;
  const isUsable = scene.is !== "opening";
  const isBusy = goingTo?.is === "new";
  const begin = startButton(s, null, ["New play", ""], isUsable);
  return {
    begin: { ...begin, isBusy },
    openFile: startButton(s, null, ["Open a file", ""], isUsable),
    callOff:
      goingTo?.is === "file" && goingTo.isTaken !== true
        ? {
            label: goingTo.isCalledOff ? "Stopping" : "Cancel",
            isBusy: goingTo.isCalledOff,
            isDisabled: goingTo.isCalledOff,
          }
        : null,
  };
}

/** While no scene is open the main button tries all of it again. */
function unlistedOf(s: PageRootState): Trouble | null {
  const { unlisted, scene } = s.page;
  if (unlisted === null || scene.is !== "open") return null;
  const isBusy = unlisted === "trying";
  const again = startButton(s, null, ["Try again", ""]);
  return {
    text: "The scenes on this phone cannot be read.",
    again: isBusy ? { label: "Trying again", isBusy, isDisabled: true } : again,
  };
}

/** The page before and after AR; `nowMs` is the time of day. */
export function startView(
  s: PageRootState,
  nowMs: number = Date.now(),
): StartView {
  const { scene, reason, said, asking, goingTo, hasMore, nameDraft } = s.page;
  const askedOf = s.page.scenes?.find((o) => o.sceneId === s.page.askingId);
  const isStuck = scene.is === "busy" || scene.is === "failed";
  const mine = scene.is === "open" ? openOne(s) : null;
  const { all, others } = shelfOf(s, mine);
  const card = cardOf(s, all, mine, nowMs);
  const title = mine === null ? "" : titleOf(all, mine, nowMs);
  // Said of an AR that can be started now.
  const isNext = isReadyForAr(s) && goingTo === null && undecided(s) === 0;
  return {
    text: statusText(s, isStuck),
    isBad: reason !== null || isStuck,
    isSaid: reason !== null || said !== null,
    card,
    does: isStuck ? "retry" : "start",
    start: mainButton(s, isStuck),
    hint: isNext ? headphones(s) : "",
    others: others.map((one) => tileOf(s, all, one, nowMs)),
    unlisted: unlistedOf(s),
    ...waysOf(s),
    zipNote: zipNote(s),
    cropNote: cropNote(s),
    deletes: asking === null ? deleteButtons(s) : [],
    more:
      hasMore && mine !== null
        ? {
            title: card.is === "welcome" ? "New play" : title,
            name: nameDraft ?? mine.name ?? "",
            unnamed: dayAndTime(mine.madeAtMs, nowMs),
          }
        : null,
    question:
      asking !== null
        ? questionOf(s, asking, title, card)
        : askedOf === undefined
          ? null
          : listedQuestion(s, titleOf(all, askedOf, nowMs)),
    // It tells why a scene does not open, too.
    log: startButton(s, "log", ["Save the log", "Writing the log"], true),
    wantsLog:
      reason !== null ||
      isStuck ||
      scene.is === "opening" ||
      s.page.unlisted !== null,
    trouble: troubleOf(s),
    mayBeCleared:
      s.page.mayBeCleared && (card.copy !== null || others.length > 0),
  };
}
