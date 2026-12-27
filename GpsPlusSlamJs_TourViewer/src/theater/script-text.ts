/**
 * A script as people write it, `Name: words` line by line, and the parts of a
 * play that it stands for: there and back.
 *
 * Sidecar: `script-text.ts.md`.
 */

import type { ScriptLine } from "./play-script";

/** Whoever can speak. */
export interface Speaker {
  readonly actorId: string;
  readonly name: string;
}

/** A line as it was read: it has no id yet. */
export type ReadLine = Pick<ScriptLine, "text" | "note"> &
  (
    | { readonly actorId: string }
    /** Nobody has the name before its colon. */
    | { readonly actorId: null; readonly name: string }
  );
export interface ReadPart {
  readonly lines: readonly ReadLine[];
}

/** What a script may hold at most: more than any play that is acted with a
 *  phone, and little enough to be read again with every change. */
export const MOST_LINES = 2000;
export const MOST_CHARACTERS = 200_000;

export type ScriptReading =
  | {
      readonly kind: "refused";
      readonly tooMany: "lines" | "characters";
      readonly has: number;
      readonly most: number;
    }
  | {
      readonly kind: "read";
      /** None is empty. */
      readonly parts: readonly ReadPart[];
      /** Each name that nobody has, as it was written first, and how many
       *  lines it says. */
      readonly unknown: readonly {
        readonly name: string;
        readonly lines: number;
      }[];
      /** What stands before the first name: nobody says it, and it is in no
       *  part. Empty when there is nothing. */
      readonly before: string;
    };

/** A longer text before a colon, or one of more words, is a sentence and no
 *  name that nobody has. */
const LONGEST_NAME = 40;
const MOST_NAME_WORDS = 3;
/** Nobody's name and note together are longer. */
const LONGEST_HEAD = 300;

const LINE_END = /\r\n|[\n\r\u0085\u2028\u2029]/;
/** Lines of only these part a script in Markdown. */
const RULE = /^(?:[-*_=]\s*){3,}$/;
/** What a chat puts before a line: marks of a quote, bullets, numbers. */
const BULLETS = /^(?:>\s*|[-+*•·‣\u2013\u2014]\s+|\d{1,3}[.)]\s+)+/;
const QUOTED = /^(?:>\s*)+/;
const QUOTES = `"'“”„‟«»‘’‚‹›`;
/** Bold and quotes around a name. */
const AROUND = `*_\`${QUOTES}`;

export const oneLine = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

/** Two names that differ in nothing else are the same. */
export const nameKey = (name: string): string =>
  oneLine(name).normalize("NFC").toLowerCase().normalize("NFC");

function trimmedOf(text: string, marks: string): string {
  let [from, to] = [0, text.length];
  const isMark = (at: number): boolean =>
    marks.includes(text[at]!) || /\s/.test(text[at]!);
  while (from < to && isMark(from)) from++;
  while (to > from && isMark(to - 1)) to--;
  return text.slice(from, to);
}

/** The name that is left of `written` without any marks around it, however
 *  they are mixed. */
function bareName(written: string): string {
  const name = oneLine(trimmedOf(written, AROUND)).replace(BULLETS, "");
  return name === written ? name : bareName(name);
}

interface Head {
  readonly name: string;
  readonly note: string;
}

/** What `head`, the text before a colon, can be split into: all of it a name,
 *  or a name and a note in brackets behind it. */
function headsOf(head: string): Head[] {
  const heads: Head[] = [{ name: head, note: "" }];
  const inner = trimmedOf(head, AROUND);
  if (!inner.endsWith(")")) return heads;
  for (let at = head.indexOf("("); at > 0; at = head.indexOf("(", at + 1)) {
    const note = oneLine(head.slice(at + 1, head.lastIndexOf(")")));
    heads.push({ name: head.slice(0, at), note });
  }
  return heads;
}

const colonsOf = (line: string): number[] =>
  [...line.slice(0, LONGEST_HEAD).matchAll(/:/g)].map(({ index }) => index);

/** The first colon that is not within brackets. */
function plainColon(line: string): number {
  let depth = 0;
  for (let at = 0; at < Math.min(line.length, LONGEST_HEAD); at++) {
    const c = line[at];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === ":" && depth === 0) return at;
  }
  return -1;
}

/** Whether `name` before the colon at `at` of `line` looks like one, although
 *  nobody has it. */
function looksLikeName(name: string, line: string, at: number): boolean {
  const isTimeOrLink =
    line[at + 1] === "/" || /^\d:\d/.test(line.slice(at - 1, at + 2));
  return (
    !isTimeOrLink &&
    /\p{L}/u.test(name) &&
    !/[,;!?"“”„«»]/.test(name) &&
    [...name].length <= LONGEST_NAME &&
    name.split(" ").length <= MOST_NAME_WORDS
  );
}

/** `rest` behind the colon without the end of what was opened before the
 *  name: `**Ada:** Yes`, or `"Ada: Yes"`. */
function wordsBehind(rest: string, head: string): string {
  const words = oneLine(rest);
  const open = head.trim();
  const bold = /^[*_`]+/.exec(open)?.[0] ?? "";
  if (bold !== "" && !open.includes(bold, bold.length)) {
    if (words.startsWith(bold)) return oneLine(words.slice(bold.length));
    if (words.endsWith(bold)) return oneLine(words.slice(0, -bold.length));
  }
  const isQuote = (c: string | undefined): boolean =>
    c !== undefined && QUOTES.includes(c);
  const isWhole =
    isQuote(open[0]) &&
    ![...open.slice(1)].some(isQuote) &&
    isQuote(words.at(-1));
  return isWhole ? oneLine(words.slice(0, -1)) : words;
}

type Named = (name: string) => string | undefined;

/** `line` when it begins with a name that somebody has; `isBare`: also with
 *  marks around the name. */
function knownIn(
  line: string,
  actorOf: Named,
  isBare: boolean,
): ReadLine | null {
  for (const at of colonsOf(line)) {
    const head = line.slice(0, at);
    for (const { name, note } of headsOf(head)) {
      const asIs = actorOf(name);
      const actorId =
        asIs ??
        (isBare
          ? (actorOf(trimmedOf(name, AROUND)) ?? actorOf(bareName(name)))
          : undefined);
      if (actorId === undefined) continue;
      const rest = line.slice(at + 1);
      const text = asIs === undefined ? wordsBehind(rest, head) : oneLine(rest);
      return { actorId, text, ...(note !== "" && { note }) };
    }
  }
  return null;
}

/** `line` when it begins with something that looks like a name. */
function unknownIn(line: string): ReadLine | null {
  const at = plainColon(line);
  if (at < 0) return null;
  const head = line.slice(0, at);
  const { name: written, note } = headsOf(head)[1] ?? headsOf(head)[0]!;
  const name = bareName(written);
  if (!looksLikeName(name, line, at)) return null;
  const text = wordsBehind(line.slice(at + 1), head);
  return { actorId: null, name, text, ...(note !== "" && { note }) };
}

function lineIn(line: string, actorOf: Named): ReadLine | null {
  const plain = line.replace(BULLETS, "");
  return (
    knownIn(line, actorOf, false) ??
    knownIn(plain, actorOf, true) ??
    unknownIn(plain)
  );
}

/** The parts that `text` stands for, or why it is not read. */
export function scriptIn(
  text: string,
  cast: readonly Speaker[],
): ScriptReading {
  if (text.length > MOST_CHARACTERS) {
    const [has, most] = [text.length, MOST_CHARACTERS];
    return { kind: "refused", tooMany: "characters", has, most };
  }
  const rows = text.replace(/^\uFEFF/, "").split(LINE_END);
  if (rows.length > MOST_LINES) {
    const [has, most] = [rows.length, MOST_LINES];
    return { kind: "refused", tooMany: "lines", has, most };
  }
  const actorIds = new Map<string, string>();
  for (const { actorId, name } of cast) {
    const key = nameKey(name);
    if (key !== "" && !actorIds.has(key)) actorIds.set(key, actorId);
  }
  const actorOf: Named = (name) => actorIds.get(nameKey(name));

  const parts: { lines: ReadLine[] }[] = [];
  const unknown = new Map<string, { name: string; lines: number }>();
  let before = "";
  let isNewPart = true;
  for (const row of rows) {
    const line = row.trim();
    const words = oneLine(line.replace(QUOTED, ""));
    if (words === "" || RULE.test(words)) {
      isNewPart = true;
      continue;
    }
    const read = lineIn(line, actorOf);
    const last = parts.at(-1)?.lines;
    if (read === null) {
      if (last === undefined) before = oneLine(`${before} ${words}`);
      else {
        const one = last.at(-1)!;
        last[last.length - 1] = {
          ...one,
          text: oneLine(`${one.text} ${words}`),
        };
      }
      continue;
    }
    if (read.actorId === null) {
      const key = nameKey(read.name);
      const { name, lines } = unknown.get(key) ?? { name: read.name, lines: 0 };
      unknown.set(key, { name, lines: lines + 1 });
    }
    if (isNewPart || last === undefined) parts.push({ lines: [read] });
    else last.push(read);
    isNewPart = false;
  }
  return { kind: "read", parts, unknown: [...unknown.values()], before };
}

/** The parts as text. Whoever is not in the cast has the id for a name. */
export function textOf(
  parts: readonly ReadPart[],
  cast: readonly Speaker[],
): string {
  const names = new Map(cast.map(({ actorId, name }) => [actorId, name]));
  const lineOf = (line: ReadLine): string => {
    const name =
      line.actorId === null
        ? line.name
        : (names.get(line.actorId) ?? line.actorId);
    const note = oneLine(line.note ?? "");
    const head = note === "" ? oneLine(name) : `${oneLine(name)} (${note})`;
    return `${head}: ${oneLine(line.text)}`.trim();
  };
  return parts
    .filter(({ lines }) => lines.length > 0)
    .map(({ lines }) => lines.map(lineOf).join("\n"))
    .join("\n\n");
}
