/**
 * What the page of who plays says about the text: its one entry below the
 * stage, the page on which it is typed, and the question who says the lines
 * of a name that nobody has.
 *
 * Sidecar: `text-view.ts.md`.
 */

import { actorsLeft, castInUse, type TheaterScene } from "../theater-document";
import { allCalledFirst, calledFirst } from "./actor-words";
import { FULL } from "./add-actor";
import type { CastRootState } from "./cast-slice";
import type { StartButton } from "./page-button";
import { inWords } from "./page-view";
import { count } from "./scene-words";
import { nameKey, oneLine } from "./script-text";
import {
  BEFORE,
  NOBODY,
  answerFor,
  outOf,
  readTyped,
  textOfScene,
  type Answer,
  type AskedName,
  type TypedText,
} from "./text-speakers";

type Read = Extract<TypedText, { kind: "read" }>;
type Refused = Extract<TypedText, { kind: "refused" }>;

/** The way to the text, on the stage. */
interface TextEntry {
  /** Its first line, or what can be done where there is none. */
  readonly label: string;
  /** Empty without a text. */
  readonly note: string;
  readonly hasText: boolean;
}

interface TextView {
  readonly text: string;
  readonly isEmpty: boolean;
  /** Nothing can be typed while something runs. */
  readonly isBusy: boolean;
  readonly status: string;
  /** What was said of the last step, in place of the status. */
  readonly said: { readonly text: string; readonly isBad: boolean } | null;
  /** Lines of somebody who was taken out can go to another one. */
  readonly left: StartButton | null;
  readonly does: "paste" | "ask" | "leave";
  readonly main: StartButton;
  readonly openFile: StartButton;
  readonly copyPrompt: StartButton;
  readonly takeOut: StartButton;
}

interface SpeakerRow {
  readonly key: string;
  readonly name: string;
  readonly note: string;
  /** Empty: not chosen yet. */
  readonly answer: Answer;
  readonly options: readonly {
    readonly value: Answer;
    readonly label: string;
  }[];
}

export interface SpeakersView {
  readonly is: "speakers";
  readonly title: string;
  readonly rows: readonly SpeakerRow[];
  /** Rows that may have been read otherwise than they were meant; empty for
   *  none. */
  readonly doubt: string;
  /** Why it cannot be used so; empty for nothing. */
  readonly trouble: string;
  readonly use: StartButton;
}

type Buttons = (
  label: string,
  runs?: {
    readonly is: CastRootState["cast"]["busy"];
    readonly label: string;
  } | null,
  isUsable?: boolean,
) => StartButton;

const sceneOf = (s: CastRootState): TheaterScene => s.theater.document.scene;

/** As far as it is typed, as it waits, or as it is in the play. */
const shownText = (s: CastRootState): string =>
  s.cast.textDraft ?? sceneOf(s).typed ?? textOfScene(sceneOf(s));

let last: {
  readonly scene: TheaterScene;
  readonly text: string;
  readonly room: number;
  readonly typed: TypedText;
} | null = null;
/** What the shown text says, as far as it was read; read once for each change
 *  of that. */
export function typedOf(s: CastRootState): TypedText {
  const scene = sceneOf(s);
  const text = s.cast.textRead ?? scene.typed ?? textOfScene(scene);
  const room = actorsLeft(s.theater.document);
  const isLast =
    last?.scene === scene && last.text === text && last.room === room;
  if (last === null || !isLast) {
    last = { scene, text, room, typed: readTyped(scene, text, room) };
  }
  return last.typed;
}

const speakersIn = ({ parts = [] }: TheaterScene): string[] =>
  parts.flatMap(({ lines }) => lines.map((line) => line.actorId));

/** How many lines nobody on the stage says. */
const leftLines = (scene: TheaterScene): number =>
  speakersIn(scene).filter(
    (id) => !scene.actors.some((actor) => actor.actorId === id),
  ).length;

/** Whether lines of one who was taken out belong to another one of that name
 *  now. */
export function isLeftTo(scene: TheaterScene): boolean {
  const { actors, removed = [] } = scene;
  const speak = new Set(speakersIn(scene));
  return removed.some(
    (out) =>
      speak.has(out.actorId) &&
      actors.some((one) => nameKey(one.name) === nameKey(out.name)),
  );
}

const number = new Intl.NumberFormat("en");
export const tooLongWords = ({ tooMany, has, most }: Refused): string =>
  `This text has ${number.format(has)} ${tooMany}. A play can have ${number.format(most)}.`;

/** So many names are told one by one. */
const TOLD = 3;
/** What is missing before the text can be used; empty for nothing. */
function missingWords({ asked, before, nobody }: Read): string {
  const names = asked.filter((one) => one.isNeeded).map((one) => one.name);
  if (names.length > TOLD) return `${names.length} names are new here.`;
  if (names.length > 0) {
    return `${inWords.format(names)} ${names.length === 1 ? "is" : "are"} new here.`;
  }
  if (before !== "") return "The first line has no name.";
  const [first] = nobody;
  if (first === undefined) return "";
  return nobody.length === 1
    ? `${quoted(first)} has no name.`
    : `${nobody.length} lines have no name.`;
}
/** So many letters of what is only named are shown. */
const SHOWN = 30;
const quoted = (text: string): string => {
  const all = [...text];
  const isLong = all.length > SHOWN;
  const start = all.slice(0, SHOWN).join("").trimEnd();
  return `\u201c${isLong ? `${start}\u2026` : text}\u201d`;
};
/** Said of rows that were taken for more words of the line above. */
function doubtWords({ doubtful }: Read): string {
  const [first] = doubtful;
  if (first === undefined) return "";
  const n = doubtful.length - 1;
  return n === 0
    ? `${quoted(first.name)} may be a name. It is read as words.`
    : `${quoted(first.name)} and ${n} more may be names. They are read as words.`;
}
/** Said where the page of the text was left so. */
export const waitsWords = (typed: Read): string =>
  `The text waits. ${missingWords(typed)}`;

/** What lies below the stage. */
export function textEntry(s: CastRootState): TextEntry {
  const scene = sceneOf(s);
  const { parts, typed } = scene;
  if (typed !== undefined) {
    const label = typed.split("\n").map(oneLine).find(Boolean) ?? "";
    return { label, note: "Not used yet", hasText: true };
  }
  if (parts === undefined) {
    return { label: "Write or paste a text", note: "", hasText: false };
  }
  const [label = ""] = textOfScene(scene).split("\n", 1);
  const left = leftLines(scene);
  const note = [
    count(speakersIn(scene).length, "line", "lines"),
    ...(left === 0 ? [] : [`${left} without anybody`]),
  ].join(", ");
  return { label, note, hasText: true };
}

function statusOf(typed: TypedText, isEmpty: boolean): string {
  if (isEmpty) return "One line each: a name, a colon, the words.";
  if (typed.kind === "refused") return tooLongWords(typed);
  const missing = missingWords(typed);
  if (missing !== "") return missing;
  const { lines, comes } = typed;
  return [
    `${count(lines, "line", "lines")}.`,
    ...(comes.length === 0
      ? []
      : [`${allCalledFirst(comes)} will come on the stage.`]),
    doubtWords(typed),
  ]
    .filter(Boolean)
    .join(" ");
}

/** Whether what is typed is another text than the play has. */
export const isTyping = (s: CastRootState): boolean =>
  s.cast.isText && shownText(s) !== textOfScene(sceneOf(s));

/** Whether nobody has to be asked about the shown text. */
export function isAllKnown(typed: TypedText): boolean {
  return typed.kind === "read" && missingWords(typed) === "";
}

/** `null` while the page of the text is not open. */
export function textView(s: CastRootState, button: Buttons): TextView | null {
  const { isText, busy, said, sheet } = s.cast;
  if (!isText) return null;
  const text = shownText(s);
  const isEmpty = text.trim() === "";
  const typed = typedOf(s);
  const lines =
    typed.kind === "refused"
      ? 0
      : typed.asked.reduce((n, o) => n + (o.isNeeded ? 0 : o.lines), 0);
  const isAsking = typed.kind === "read" && !isAllKnown(typed);
  const pastes = { is: "pasting", label: "Pasting" } as const;
  return {
    ...{ text, isEmpty, isBusy: busy !== null },
    status: statusOf(typed, isEmpty),
    said: sheet === null ? said : null,
    left:
      lines === 0 || isAsking
        ? null
        : button(
            `${count(lines, "line", "lines")} without anybody. Choose who`,
          ),
    does: isEmpty ? "paste" : isAsking ? "ask" : "leave",
    main: isEmpty ? button("Paste", pastes) : button("Done"),
    openFile: button("Open a text file", { is: "opening", label: "Opening" }),
    copyPrompt: button("Copy a prompt for an AI app", {
      ...{ is: "copying", label: "Copying" },
    }),
    takeOut: button("Take out"),
  };
}

function rowOf(
  { actors }: TheaterScene,
  { key, name, lines, isNeeded, outId }: AskedName,
  answer: Answer,
): SpeakerRow {
  const says = lines === 1 ? "says it" : "says them";
  return {
    ...{ key, name, note: count(lines, "line", "lines"), answer },
    options: [
      {
        value: "",
        label: isNeeded ? "Choose who" : "Nobody for now",
      },
      {
        value: "new",
        label: outId === undefined ? `${name} is new` : `${name} comes back`,
      },
      ...actors.map((one) => ({
        value: `actor:${one.actorId}` as const,
        label: `${calledFirst(one.name)} ${says}`,
      })),
    ],
  };
}

/** A row holds one line of the screen: more of its words are never seen. */
const ROW_LETTERS = 200;
/** The row for `texts`, before which stands no name; none without any. */
function looseRow(
  { actors }: TheaterScene,
  key: typeof BEFORE | typeof NOBODY,
  texts: readonly string[],
  answer: Answer,
): SpeakerRow[] {
  if (texts.length === 0) return [];
  const [them, before] =
    texts.length === 1
      ? ["it", "No name before it"]
      : ["them", `${texts.length} lines without a name`];
  return [
    {
      ...{ key, name: texts.join(" / ").slice(0, ROW_LETTERS), note: before },
      answer,
      options: [
        { value: "", label: "Choose who" },
        ...actors.map((one) => ({
          value: `actor:${one.actorId}` as const,
          label: `${calledFirst(one.name)} says ${them}`,
        })),
        { value: "out", label: `Leave ${them} out` },
      ],
    },
  ];
}

/** How many more can play besides those who come by themselves, and whether
 *  one that is asked for would take such a place: whoever was taken out and is
 *  still needed has kept theirs. */
export function placesIn(
  s: CastRootState,
  { comes }: Read,
): {
  readonly room: number;
  readonly needsPlace: (outId: string | undefined) => boolean;
} {
  const { scene, draft } = s.theater.document;
  const { removed = [] } = castInUse(scene, draft ? [draft] : []);
  const kept = new Set(removed.map((one) => one.actorId));
  const needsPlace = (outId: string | undefined): boolean =>
    outId === undefined || !kept.has(outId);
  const n = comes.filter((name) =>
    needsPlace(outOf(scene, name)?.actorId),
  ).length;
  return { room: actorsLeft(s.theater.document) - n, needsPlace };
}

/** Whether every name that needs one has an answer, and all find room. */
export function mayBeUsed(s: CastRootState): boolean {
  const view = speakersView(s, () => ({
    ...{ label: "", isBusy: false, isDisabled: false },
  }));
  return view !== null && view.trouble === "" && isAnswered(s, view);
}
function isAnswered(s: CastRootState, { rows }: Pick<SpeakersView, "rows">) {
  const typed = typedOf(s);
  if (typed.kind === "refused") return false;
  const spare = typed.asked.filter((o) => !o.isNeeded).map((o) => o.key);
  return rows.every(({ key, answer }) => answer !== "" || spare.includes(key));
}

/** `null` while it is not asked. */
export function speakersView(
  s: CastRootState,
  button: Buttons,
): SpeakersView | null {
  const { sheet } = s.cast;
  const typed = typedOf(s);
  if (sheet?.is !== "speakers" || typed.kind === "refused") return null;
  const scene = sceneOf(s);
  const { answers } = sheet;
  const { asked, before, nobody } = typed;
  const first = before === "" ? [] : [before];
  const rows = [
    ...looseRow(scene, BEFORE, first, answerFor(answers, BEFORE)),
    ...looseRow(scene, NOBODY, nobody, answerFor(answers, NOBODY)),
    ...asked.map((one) => rowOf(scene, one, answerFor(answers, one.key))),
  ];
  const { room, needsPlace } = placesIn(s, typed);
  const n = asked.filter(
    (one) => answerFor(answers, one.key) === "new" && needsPlace(one.outId),
  ).length;
  const isFull = n > room;
  const trouble = isFull ? FULL.actors : "";
  const isReady = isAnswered(s, { rows }) && !isFull;
  return {
    ...{ is: "speakers", title: "Who says these lines?", rows, trouble },
    doubt: doubtWords(typed),
    use: button("Use the text", null, isReady),
  };
}
