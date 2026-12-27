/**
 * What the page says and offers on which a person puts together who plays:
 * the stage with all of them, one figure, and what comes up from below.
 *
 * Sidecar: `cast-view.ts.md`.
 */

import {
  fullOf,
  keptTakes,
  NEW_SCENE,
  type SceneStep,
} from "../theater-document";
import { called } from "./actor-words";
import { FULL } from "./add-actor";
import {
  mayCallOff,
  type CastRootState,
  type CastState,
  type CastTab,
} from "./cast-slice";
import { isCastStep, undoWords } from "./cast-words";
import { isPainted, sizeIn } from "./characters";
import { figureNamed, type OwnFigure } from "./own-figure";
import { startButton, troubleOf, type StartButton } from "./page-button";
import { inWords } from "./page-view";
import { count } from "./scene-words";
import { headphones, NO_AR, openTitle, type OwnPart } from "./start-view";
import {
  isTyping,
  isAllKnown,
  speakersView,
  textEntry,
  textView,
  typedOf,
  type SpeakersView,
} from "./text-view";

/** One who stands on a stage. */
export interface CastFigure {
  readonly actorId: string;
  readonly libraryId: string;
  readonly name: string;
  readonly own?: OwnPart;
  /** Of the whole picture, metres. */
  readonly tallM: number;
  /** Said below the name; empty for nothing. */
  readonly note: string;
}

/** Whom the page paints itself, to be chosen. */
interface Painted {
  readonly libraryId: string;
  readonly name: string;
}

/** Something about the open figure that wants an answer. */
interface Notice {
  readonly title: string;
  readonly text: string;
  readonly button: StartButton | null;
}

/** That a figure was cut from a sheet of poses, and the way back. */
interface CutLine {
  readonly text: string;
  readonly whole: StartButton;
}

interface FigureView {
  readonly actorId: string;
  /** As it is being written. */
  readonly name: string;
  /** Another one is another picture of it, to be read anew. */
  readonly look: string;
  readonly proofs: number;
  readonly tab: CastTab;
  /** Those that can be chosen; none where there is only one. */
  readonly tabs: readonly { readonly is: CastTab; readonly label: string }[];
  readonly notice: Notice | null;
  /** What it says of itself while it speaks. */
  readonly says: string;
  readonly figure: OwnFigure | null;
  /** With those who are as tall as they are. Its own height stands at the
   *  slider; the empty note keeps all feet on one line. */
  readonly beside: readonly CastFigure[];
  readonly cutFrom: CutLine | null;
  readonly another: StartButton;
  readonly remove: StartButton;
}

type SheetView =
  | {
      readonly is: "add";
      readonly title: string;
      readonly painted: readonly Painted[];
      readonly saved: readonly { readonly id: string; readonly name: string }[];
      /** One more figure of its own fits into the play: only those that the
       *  page paints can be chosen otherwise. */
      readonly hasRoom: boolean;
      /** Why some of them cannot be seen or chosen; empty for nothing. */
      readonly trouble: string;
      /** What is done with the one that was chosen; empty for nothing. */
      readonly reads: string;
    }
  | {
      readonly is: "name";
      readonly title: string;
      readonly name: string;
      readonly cutFrom: CutLine | null;
      readonly add: StartButton;
    }
  | {
      readonly is: "remove";
      readonly title: string;
      readonly text: string;
      readonly yes: StartButton;
    }
  | SpeakersView;

interface CastView {
  readonly title: string;
  /** The layer on top can be closed: nothing is being written. */
  readonly mayClose: boolean;
  readonly undo: StartButton;
  readonly redo: StartButton;
  readonly said: { readonly text: string; readonly isBad: boolean } | null;
  readonly trouble: ReturnType<typeof troubleOf>;
  readonly stage: readonly CastFigure[];
  /** One more, beside the main button. */
  readonly more: StartButton;
  /** The main thing to do. */
  readonly does: "add" | "act";
  readonly main: StartButton;
  readonly hint: string;
  /** The one way to the text. */
  readonly entry: ReturnType<typeof textEntry>;
  /** `null`: the text is not open. */
  readonly text: ReturnType<typeof textView>;
  /** `null`: only the stage or the text is seen. */
  readonly figure: FigureView | null;
  readonly sheet: SheetView | null;
}

/** The one from the character maker has drawn mouths, and is cut out. */
const mayHaveBehind = (figure: OwnFigure): boolean => figure.hasMouths !== true;

const metres = (m: number): string => `${m.toFixed(2)}\u00a0m`;

/** The heights that can be chosen, metres. */
export const HEIGHTS = { least: 0.2, most: 2.6, step: 0.05 } as const;

function button(
  { page, cast }: CastRootState,
  label: string,
  runs: {
    readonly is: CastState["busy"];
    readonly label: string;
  } | null = null,
  isUsable = true,
): StartButton {
  const isBusy = runs !== null && cast.busy === runs.is;
  return {
    label: isBusy ? runs.label : label,
    isBusy,
    isDisabled: cast.busy !== null || page.busy !== null || !isUsable,
  };
}

function figuresOf(s: CastRootState): CastFigure[] {
  const { actors, figures } = s.theater.document.scene;
  return actors.map(({ actorId, libraryId, name }) => {
    const figure = figureNamed(figures, libraryId);
    return {
      ...{ actorId, libraryId, name },
      ...(!isPainted(libraryId) && {
        own: {
          sceneId: s.page.sceneId ?? "",
          name,
          ...(figure && { figure }),
        },
      }),
      tallM: sizeIn(figures, libraryId).sizeM,
      note: "",
    };
  });
}
/** The tallest and the smallest that the page paints: everybody has seen
 *  them. */
const COMPARED = ["builtin:king", "builtin:squirrel"];
const beside = (): CastFigure[] =>
  NEW_SCENE.actors
    .filter(({ libraryId }) => COMPARED.includes(libraryId))
    .map(({ actorId, libraryId, name }) => {
      const tallM = sizeIn(undefined, libraryId).sizeM;
      // Those of the play may have the same id.
      const id = `beside:${actorId}`;
      return { actorId: id, libraryId, name, tallM, note: metres(tallM) };
    });

const TABS: Readonly<Record<CastTab, string>> = {
  picture: "Picture",
  head: "Head",
  height: "Height",
};

function noticeOf(s: CastRootState, figure: OwnFigure | null): Notice | null {
  const behind = s.cast.behind[figure?.figureId ?? ""] ?? "none";
  if (behind === "plain") {
    const isFull = fullOf(s.theater.document, s.cast.actorId) !== null;
    const runs = { is: "cutting", label: "Taking it away" } as const;
    const text = `So the figure is a rectangle. ${
      isFull
        ? `Without it this would be one more figure. ${FULL.figures}`
        : "The page can take that colour away."
    }`;
    return {
      ...{ title: "This picture has an even background.", text },
      button: button(s, "Take the background away", runs, !isFull),
    };
  }
  if (behind === "busy") {
    return {
      title: "There is something behind the figure.",
      text: "As it is, the whole photo moves like a card. In your gallery app, hold a finger on the person, save what it cuts out, and choose that as another picture.",
      button: null,
    };
  }
  return null;
}

/** The words while a picture is read, in the sheet and on a button. */
const READING = "Reading the picture";
const READS: Partial<Record<NonNullable<CastState["busy"]>, string>> = {
  reading: READING,
  posing: "Cutting the poses",
  changing: READING,
};

/** `figureId`: of the figure it is about; `null` for one without a name. */
function cutLine(s: CastRootState, figureId: string | null): CutLine | null {
  const { cutFrom } = s.cast;
  if (cutFrom === null || cutFrom.figureId !== figureId) return null;
  const isNew = figureId === null;
  const is = isNew ? "reading" : "changing";
  const fits = isNew || fullOf(s.theater.document, s.cast.actorId) === null;
  return {
    text: `Cut from a sheet of ${cutFrom.poses} poses.`,
    whole: button(s, "Use the whole picture", { is, label: READING }, fits),
  };
}

function figureView(
  s: CastRootState,
  all: readonly CastFigure[],
): FigureView | null {
  const one = all.find((o) => o.actorId === s.cast.actorId);
  if (one === undefined) return null;
  const figure = one.own?.figure ?? null;
  const { behind } = s.cast;
  const isCard =
    figure !== null &&
    mayHaveBehind(figure) &&
    (behind[figure.figureId] ?? "none") !== "none";
  // A rectangle has no neck.
  const tabs: readonly CastTab[] =
    figure === null
      ? []
      : isCard
        ? ["picture", "height"]
        : ["picture", "head", "height"];
  const tab = tabs.includes(s.cast.tab) ? s.cast.tab : "picture";
  return {
    ...{ actorId: one.actorId, tab, figure },
    name: s.cast.nameDraft ?? one.name,
    // The outline of a picture that is lost has the name on it.
    look: JSON.stringify([one.libraryId, figure, one.own && one.name]),
    proofs: s.cast.proofs,
    tabs: tabs.map((is) => ({ is, label: TABS[is] })),
    notice: noticeOf(s, figure),
    says: `Hello, I am ${called(one.name)}.`,
    beside: tab === "height" ? [...beside(), { ...one, note: "\u00a0" }] : [],
    cutFrom: figure && cutLine(s, figure.figureId),
    another: button(s, "Another picture"),
    remove: button(s, `Remove ${called(one.name)}`),
  };
}

function sheetView(s: CastRootState): SheetView | null {
  const { sheet, library } = s.cast;
  const { scene } = s.theater.document;
  if (sheet === null) return null;
  if (sheet.is === "speakers") {
    return speakersView(s, (...of) => button(s, ...of));
  }
  if (sheet.is === "name") {
    return {
      ...{ is: "name", title: "What is the name?", name: sheet.name },
      cutFrom: sheet.chosen.is === "file" ? cutLine(s, null) : null,
      add: button(
        s,
        "Put on the stage",
        { is: "adding", label: "Putting on the stage" },
        sheet.name.trim() !== "",
      ),
    };
  }
  if (sheet.is === "add") {
    const hasRoom = fullOf(s.theater.document, sheet.actorId) === null;
    const painted = NEW_SCENE.actors.map((one) => one.name);
    const trouble = [
      hasRoom ? "" : `${FULL.figures} ${inWords.format(painted)} still fit.`,
      library.is === "failed" ? library.why : "",
    ];
    return {
      is: "add",
      title: sheet.actorId === null ? "Who takes part?" : "Another picture",
      painted: NEW_SCENE.actors.map(({ libraryId, name }) => ({
        ...{ libraryId, name },
      })),
      saved: library.is === "ready" ? library.all : [],
      hasRoom,
      trouble: trouble.filter(Boolean).join(" "),
      reads: s.cast.busy === null ? "" : (READS[s.cast.busy] ?? ""),
    };
  }
  const who = called(
    scene.actors.find((one) => one.actorId === sheet.actorId)?.name ?? "",
  );
  const n = keptTakes(scene).filter(
    (take) => take.actorId === sheet.actorId,
  ).length;
  return {
    is: "remove",
    title: `Remove ${who}?`,
    text: `${count(n, "take goes", "takes go")} to the bin with ${who}. Undo brings all of it back.`,
    yes: button(s, "Remove"),
  };
}

/** What is typed is undone like a step, once it can be one. */
function stepButtons(s: CastRootState): Pick<CastView, "undo" | "redo"> {
  const { past, future } = s.theater.document;
  if (!isTyping(s)) {
    return {
      undo: stepButton(s, "Undo", past.at(-1)),
      redo: stepButton(s, "Redo", future.at(-1)),
    };
  }
  return {
    undo: button(s, "Undo what is typed", null, isAllKnown(typedOf(s))),
    redo: button(s, "Redo", null, false),
  };
}

function stepButton(
  s: CastRootState,
  word: "Undo" | "Redo",
  step: SceneStep | undefined,
): StartButton {
  const { scene } = s.theater.document;
  if (step === undefined || !isCastStep(step)) {
    return button(s, word, null, false);
  }
  return button(s, `${word} ${undoWords(scene, step)}`);
}

/** What the last step said; on the stage, from where it leads into AR, also
 *  why that did not work. */
function saidOf({ page, cast }: CastRootState): CastView["said"] {
  const isOnStage =
    cast.actorId === null && !cast.isText && cast.sheet === null;
  if (cast.said !== null || !isOnStage) return cast.said;
  if (page.reason !== null) return { text: page.reason, isBad: true };
  return page.said === null ? null : { text: page.said, isBad: false };
}

function hintOf(s: CastRootState, isEmpty: boolean): string {
  if (isEmpty) return "";
  const full = fullOf(s.theater.document) === "actors" ? FULL.actors : "";
  if (s.page.hasAr === false) return `${NO_AR} ${full}`.trim();
  if (full !== "") return full;
  return headphones(s);
}

/** `null` while the page is not open. */
export function castView(
  s: CastRootState,
  nowMs: number = Date.now(),
): CastView | null {
  if (!s.cast.isOpen) return null;
  const stage = figuresOf(s);
  const isEmpty = stage.length === 0;
  const act = startButton(
    s,
    "starting",
    ["Act it", "Starting AR"],
    s.page.scene.is === "open" && s.page.hasAr === true,
  );
  return {
    title: openTitle(s, nowMs),
    mayClose: s.page.busy === null && mayCallOff(s.cast.busy),
    ...stepButtons(s),
    said: saidOf(s),
    trouble: troubleOf(s),
    stage,
    more: button(
      s,
      "Add somebody",
      null,
      fullOf(s.theater.document) !== "actors",
    ),
    does: isEmpty ? "add" : "act",
    main: isEmpty
      ? button(s, "Add somebody")
      : { ...act, isDisabled: act.isDisabled || s.cast.busy !== null },
    hint: hintOf(s, isEmpty),
    entry: textEntry(s),
    text: textView(s, (...of) => button(s, ...of)),
    figure: figureView(s, stage),
    sheet: sheetView(s),
  };
}
